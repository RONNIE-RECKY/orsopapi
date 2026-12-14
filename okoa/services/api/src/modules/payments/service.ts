import {
  maskPhone,
  normalizePhone,
  type AdminMobilePaymentRowDTO,
  type MobilePaymentDTO,
  type MobilePaymentPurpose,
  type MobilePaymentStatus,
  type Paginated,
} from '@okoa/shared';
import { and, count, desc, eq, sql } from 'drizzle-orm';
import type { AppContext } from '../../context';
import {
  auditLogs,
  mobilePayments,
  orders,
  providers,
  serviceRequests,
  users,
  type MobilePayment,
} from '../../db/schema';
import { paymentReference } from '../../lib/crypto';
import { AppError, conflict, notFound } from '../../lib/errors';
import { isUniqueViolation } from '../../lib/pg';
import { createGateway, GatewayUnavailableError, type GatewayOutcome, type PaymentGateway } from './gateway';

export interface PaymentInput {
  userId: string;
  purpose: MobilePaymentPurpose;
  amount: number;
  phone: string;
  description: string;
  requestId?: string;
  orderId?: string;
  providerId?: string;
}

export interface PaymentHandlers {
  onSuccess(payment: MobilePayment): Promise<void>;
  onFailure?(payment: MobilePayment): Promise<void>;
}

const UNAVAILABLE = 'Mobile money is not responding right now. Try again in a minute.';

/**
 * In-app mobile money payments. Each attempt is a row; the gateway is asked for
 * the outcome until it is final, and the module that asked for the money is
 * told once, whichever process notices first.
 */
export class PaymentService {
  readonly gateway: PaymentGateway;
  private readonly handlers = new Map<MobilePaymentPurpose, PaymentHandlers>();
  private timer: NodeJS.Timeout | null = null;
  private sweeping = false;

  constructor(
    private readonly ctx: AppContext,
    gateway?: PaymentGateway,
  ) {
    this.gateway = gateway ?? createGateway(ctx.config, ctx.log);
  }

  /** Whether drivers can pay in the app at all. */
  get inApp() {
    return this.ctx.config.payments.inApp;
  }

  on(purpose: MobilePaymentPurpose, handlers: PaymentHandlers) {
    this.handlers.set(purpose, handlers);
  }

  dto(p: MobilePayment): MobilePaymentDTO {
    return {
      id: p.id,
      reference: p.reference,
      purpose: p.purpose,
      amount: p.amount,
      currency: p.currency,
      status: p.status,
      phone: p.phone,
      failureReason: p.failureReason,
      createdAt: p.createdAt.toISOString(),
      completedAt: p.completedAt?.toISOString() ?? null,
    };
  }

  /** The payer's number in international form, or the account's own number when none is given. */
  async payerPhone(userId: string, phone?: string | null) {
    if (phone) {
      const normalized = normalizePhone(phone);
      if (!normalized) throw new AppError(422, 'invalid_phone', 'Enter the mobile money number to pay from');
      return normalized;
    }
    const user = await this.ctx.db.query.users.findFirst({ where: eq(users.id, userId), columns: { phone: true } });
    if (!user) throw notFound('Account');
    return user.phone;
  }

  /**
   * Asks the payer to approve a payment. Returns the attempt, which may already
   * be settled (the sandbox answers at once) or still waiting for approval.
   */
  async request(input: PaymentInput): Promise<MobilePayment> {
    if (!this.inApp) {
      throw new AppError(409, 'payments_unavailable', 'Paying in the app is not available yet. Pay in cash.');
    }
    const { db, config } = this.ctx;
    const currency = config.billing.currency;

    let payment: MobilePayment | undefined;
    for (let attempt = 0; attempt < 3 && !payment; attempt++) {
      try {
        [payment] = await db
          .insert(mobilePayments)
          .values({
            reference: paymentReference(),
            userId: input.userId,
            purpose: input.purpose,
            requestId: input.requestId ?? null,
            orderId: input.orderId ?? null,
            providerId: input.providerId ?? null,
            amount: input.amount,
            currency,
            phone: input.phone,
            gateway: this.gateway.name,
          })
          .returning();
      } catch (err) {
        if (
          isUniqueViolation(err, 'mobile_payments_request_purpose_idx') ||
          isUniqueViolation(err, 'mobile_payments_order_idx')
        ) {
          throw conflict('payment_in_progress', 'This has already been paid, or a payment is waiting for approval');
        }
        if (!isUniqueViolation(err, 'mobile_payments_reference_unique')) throw err;
      }
    }
    if (!payment) throw new Error('Could not allocate a payment reference');

    try {
      const { externalRef, outcome } = await this.gateway.requestToPay({
        reference: payment.reference,
        amount: payment.amount,
        currency,
        phone: payment.phone,
        description: input.description,
      });
      await db.update(mobilePayments).set({ externalRef }).where(eq(mobilePayments.id, payment.id));
      if (outcome.status !== 'pending') return this.settle(payment.id, outcome);
    } catch (err) {
      if (!(err instanceof GatewayUnavailableError)) this.ctx.log.error({ err }, 'payment request failed');
      return this.settle(payment.id, { status: 'failed', reason: UNAVAILABLE });
    }
    return this.load(payment.id);
  }

  private async load(id: string) {
    const payment = await this.ctx.db.query.mobilePayments.findFirst({ where: eq(mobilePayments.id, id) });
    if (!payment) throw notFound('Payment');
    return payment;
  }

  /** Records the final outcome once, then tells whoever asked for the money. */
  private async settle(id: string, outcome: Exclude<GatewayOutcome, { status: 'pending' }>) {
    const [settled] = await this.ctx.db
      .update(mobilePayments)
      .set({
        status: outcome.status,
        failureReason: outcome.status === 'failed' ? outcome.reason : null,
        completedAt: new Date(),
      })
      .where(and(eq(mobilePayments.id, id), eq(mobilePayments.status, 'pending')))
      .returning();
    if (!settled) return this.load(id);

    const handlers = this.handlers.get(settled.purpose);
    try {
      if (settled.status === 'successful') await handlers?.onSuccess(settled);
      else await handlers?.onFailure?.(settled);
    } catch (err) {
      this.ctx.log.error({ err, paymentId: id }, 'payment follow-up failed');
    }
    return settled;
  }

  /** Asks the gateway about a waiting payment and settles it if the answer is final. */
  async refresh(payment: MobilePayment): Promise<MobilePayment> {
    if (payment.status !== 'pending') return payment;
    const timeoutMs = this.ctx.config.payments.timeoutMinutes * 60_000;
    if (!payment.externalRef) {
      // The request never reached the gateway, e.g. the process stopped mid-call.
      return Date.now() - payment.createdAt.getTime() > 60_000
        ? this.settle(payment.id, { status: 'failed', reason: UNAVAILABLE })
        : payment;
    }
    try {
      const outcome = await this.gateway.check({
        externalRef: payment.externalRef,
        phone: payment.phone,
        createdAt: payment.createdAt,
      });
      if (outcome.status !== 'pending') return this.settle(payment.id, outcome);
    } catch (err) {
      if (!(err instanceof GatewayUnavailableError)) this.ctx.log.error({ err }, 'payment status check failed');
    }
    if (Date.now() - payment.createdAt.getTime() > timeoutMs) {
      return this.settle(payment.id, { status: 'failed', reason: 'The payment was not approved in time.' });
    }
    return payment;
  }

  async sweep() {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      const pending = await this.ctx.db
        .select()
        .from(mobilePayments)
        .where(eq(mobilePayments.status, 'pending'))
        .orderBy(mobilePayments.createdAt)
        .limit(50);
      for (const p of pending) await this.refresh(p);
    } finally {
      this.sweeping = false;
    }
  }

  start(intervalMs = 4_000) {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.sweep().catch((err) => this.ctx.log.error({ err }, 'payment sweep failed'));
    }, intervalMs);
    this.timer.unref();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /**
   * A gateway saying something changed. The body is never trusted: it only
   * tells us which payment to ask the gateway about.
   */
  async onCallback(hint: { externalRef?: string; reference?: string }) {
    const where = hint.externalRef
      ? eq(mobilePayments.externalRef, hint.externalRef)
      : hint.reference
        ? eq(mobilePayments.reference, hint.reference)
        : undefined;
    if (!where) return;
    const payment = await this.ctx.db.query.mobilePayments.findFirst({ where });
    if (payment) await this.refresh(payment);
  }

  async getForUser(userId: string, id: string) {
    const payment = await this.load(id);
    if (payment.userId !== userId) throw notFound('Payment');
    return this.dto(await this.refresh(payment));
  }

  /** The latest attempt for a request or an order. */
  async latest(where: { requestId: string; purpose: MobilePaymentPurpose } | { orderId: string }) {
    const condition =
      'orderId' in where
        ? eq(mobilePayments.orderId, where.orderId)
        : and(eq(mobilePayments.requestId, where.requestId), eq(mobilePayments.purpose, where.purpose));
    const [row] = await this.ctx.db
      .select()
      .from(mobilePayments)
      .where(condition)
      .orderBy(desc(mobilePayments.createdAt))
      .limit(1);
    return row ?? null;
  }

  /**
   * Money that has to go back. The sandbox has nothing to return; real money is
   * marked for finance, who send it and record the transaction reference.
   */
  async refund(payment: MobilePayment, why: string) {
    if (payment.status !== 'successful') return;
    const sandbox = payment.gateway === 'sandbox';
    await this.ctx.db
      .update(mobilePayments)
      .set({
        status: sandbox ? 'refunded' : 'refund_due',
        refundedAt: sandbox ? new Date() : null,
        refundReference: sandbox ? 'sandbox' : null,
      })
      .where(and(eq(mobilePayments.id, payment.id), eq(mobilePayments.status, 'successful')));
    this.ctx.log.info({ paymentId: payment.id, why }, sandbox ? 'sandbox payment refunded' : 'refund due');
  }

  /* ---------- Console ---------- */

  async markRefunded(staffId: string, id: string, reference: string) {
    const [payment] = await this.ctx.db
      .update(mobilePayments)
      .set({ status: 'refunded', refundedAt: new Date(), refundedBy: staffId, refundReference: reference })
      .where(and(eq(mobilePayments.id, id), eq(mobilePayments.status, 'refund_due')))
      .returning();
    if (!payment) {
      await this.load(id);
      throw conflict('not_refund_due', 'This payment is not waiting for a refund');
    }
    await this.ctx.db.insert(auditLogs).values({
      staffId,
      action: 'payments.refunded',
      entityType: 'payment',
      entityId: id,
      note: reference,
      meta: { amount: payment.amount, reference: payment.reference },
    });
    return this.dto(payment);
  }

  async listForAdmin(q: {
    status?: MobilePaymentStatus;
    purpose?: MobilePaymentPurpose;
    page: number;
    pageSize: number;
  }): Promise<Paginated<AdminMobilePaymentRowDTO>> {
    const { db } = this.ctx;
    const where = and(
      q.status ? eq(mobilePayments.status, q.status) : undefined,
      q.purpose ? eq(mobilePayments.purpose, q.purpose) : undefined,
    );
    const [rows, [total]] = await Promise.all([
      db
        .select({
          p: mobilePayments,
          payerName: users.fullName,
          requestCode: serviceRequests.code,
          orderCode: orders.code,
          businessName: providers.businessName,
        })
        .from(mobilePayments)
        .innerJoin(users, eq(users.id, mobilePayments.userId))
        .leftJoin(serviceRequests, eq(serviceRequests.id, mobilePayments.requestId))
        .leftJoin(orders, eq(orders.id, mobilePayments.orderId))
        .leftJoin(
          providers,
          sql`${providers.id} = coalesce(${mobilePayments.providerId}, ${serviceRequests.providerId})`,
        )
        .where(where)
        .orderBy(desc(mobilePayments.createdAt))
        .limit(q.pageSize)
        .offset((q.page - 1) * q.pageSize),
      db.select({ n: count() }).from(mobilePayments).where(where),
    ]);
    return {
      items: rows.map(({ p, payerName, requestCode, orderCode, businessName }) => ({
        ...this.dto(p),
        // Finance needs the whole number to send a refund back to it.
        phone: p.status === 'refund_due' ? p.phone : maskPhone(p.phone),
        payerName,
        subjectCode: requestCode ?? orderCode ?? null,
        businessName,
      })),
      total: total?.n ?? 0,
      page: q.page,
      pageSize: q.pageSize,
    };
  }

  async refundsDue() {
    const [row] = await this.ctx.db
      .select({ n: count() })
      .from(mobilePayments)
      .where(eq(mobilePayments.status, 'refund_due'));
    return row?.n ?? 0;
  }
}
