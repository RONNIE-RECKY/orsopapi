import {
  addMonths,
  formatMoney,
  normalizePhone,
  oldestUnpaidCharge,
  type AdminBillingOverviewDTO,
  type AdminBillingRowDTO,
  type AdminPaymentInput,
  type AdminPayoutInput,
  type BillingPayResultDTO,
  type BillingPlanDTO,
  type BillingStanding,
  type BillingSummaryDTO,
  type ChargeDTO,
  type Paginated,
  type PaymentDTO,
  type PayoutDueDTO,
} from '@okoa/shared';
import { and, count, desc, eq, gte, ilike, inArray, isNotNull, lte, or, sql, type SQL } from 'drizzle-orm';
import type { AppContext } from '../../context';
import type { Database } from '../../db/client';
import {
  auditLogs,
  billingCharges,
  billingPayments,
  orders,
  providers,
  serviceRequests,
  users,
  type BillingCharge,
  type BillingPayment,
  type Provider,
} from '../../db/schema';
import { paymentReference } from '../../lib/crypto';
import { AppError, conflict, notFound } from '../../lib/errors';
import { startOfMonth } from '../../lib/time';
import type { PaymentService } from '../payments/service';

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
export type Executor = Database | Transaction;

const DAY_MS = 86_400_000;

const dateLabel = (d: Date) =>
  d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Kampala' });

export interface ServiceFeeInput {
  providerId: string;
  amount: number;
  description: string;
  requestId?: string;
  orderId?: string;
}

/**
 * The partner ledger. Charges (subscriptions, service fees, adjustments) and
 * payments are append-only; the balance is always derived from them.
 */
export class BillingService {
  private timer: NodeJS.Timeout | null = null;
  private sweeping = false;

  /** Correlated totals for the provider row in scope. */
  private readonly chargedSql = sql<number>`(select coalesce(sum(c.amount), 0) from ${billingCharges} c where c.provider_id = ${providers.id})`;
  private readonly paidSql = sql<number>`(select coalesce(sum(y.amount), 0) from ${billingPayments} y where y.provider_id = ${providers.id} and y.status = 'confirmed')`;

  constructor(
    private readonly ctx: AppContext,
    private readonly payments: PaymentService,
  ) {
    payments.on('partner_billing', {
      onSuccess: async (payment) => {
        if (!payment.providerId) return;
        await this.ctx.db.insert(billingPayments).values({
          providerId: payment.providerId,
          amount: payment.amount,
          currency: payment.currency,
          method: 'mobile_money',
          status: 'confirmed',
          reference: payment.reference,
          phone: payment.phone,
          note: payment.gateway === 'sandbox' ? 'Sandbox payment, no money moved' : null,
          confirmedAt: new Date(),
        });
        await this.refreshStanding(payment.providerId);
      },
    });
  }

  plan(): BillingPlanDTO {
    const b = this.ctx.config.billing;
    return {
      currency: b.currency,
      monthlyFee: b.monthlyFee,
      serviceFeePercent: b.serviceFeePercent,
      orderFeePercent: b.orderFeePercent,
      pairingFee: b.pairingFee,
      customerServiceFee: b.customerServiceFee,
      trialDays: b.trialDays,
      graceDays: b.graceDays,
    };
  }

  /** Quoted by partners paying outside the app so finance can match the payment. */
  accountReference(providerId: string) {
    return `OKP-${providerId.slice(0, 8).toUpperCase()}`;
  }

  /** Billing starts with a free trial the first time a business is approved. */
  trialFields(now = new Date()) {
    const end = new Date(now.getTime() + this.ctx.config.billing.trialDays * DAY_MS);
    return { trialEndsAt: end, billingRenewsAt: end };
  }

  async chargeServiceFee(db: Executor, input: ServiceFeeInput) {
    if (input.amount <= 0) return;
    await db
      .insert(billingCharges)
      .values({ kind: 'service_fee', currency: this.ctx.config.billing.currency, ...input })
      .onConflictDoNothing();
  }

  /** Money a driver paid in the app for this partner's work, held by Okoa until the next payout. */
  async creditCollection(db: Executor, input: ServiceFeeInput) {
    if (input.amount <= 0) return;
    await db
      .insert(billingCharges)
      .values({
        ...input,
        kind: 'collection',
        amount: -input.amount,
        currency: this.ctx.config.billing.currency,
      })
      .onConflictDoNothing();
  }

  /* ---------- Ledger ---------- */

  private async ledger(providerId: string) {
    const { db } = this.ctx;
    const [charges, payments] = await Promise.all([
      db
        .select()
        .from(billingCharges)
        .where(eq(billingCharges.providerId, providerId))
        .orderBy(desc(billingCharges.createdAt)),
      db
        .select()
        .from(billingPayments)
        .where(eq(billingPayments.providerId, providerId))
        .orderBy(desc(billingPayments.createdAt)),
    ]);
    return { charges, payments };
  }

  private assess(
    provider: Pick<Provider, 'trialEndsAt'>,
    charges: BillingCharge[],
    payments: BillingPayment[],
    now = new Date(),
  ): { balance: number; payBy: Date | null; standing: BillingStanding } {
    const paid = payments.filter((p) => p.status === 'confirmed').reduce((sum, p) => sum + p.amount, 0);
    const balance = charges.reduce((sum, c) => sum + c.amount, 0) - paid;
    const oldest = oldestUnpaidCharge(charges, paid);
    const payBy = oldest ? new Date(oldest.createdAt.getTime() + this.ctx.config.billing.graceDays * DAY_MS) : null;

    let standing: BillingStanding = 'active';
    if (payBy && payBy <= now) standing = 'overdue';
    else if (balance > 0) standing = 'due';
    else if (provider.trialEndsAt && provider.trialEndsAt > now) standing = 'trial';
    return { balance, payBy, standing };
  }

  private async references(charges: BillingCharge[]) {
    const { db } = this.ctx;
    const requestIds = charges.map((c) => c.requestId).filter((id): id is string => Boolean(id));
    const orderIds = charges.map((c) => c.orderId).filter((id): id is string => Boolean(id));
    const [requestCodes, orderCodes] = await Promise.all([
      requestIds.length
        ? db
            .select({ id: serviceRequests.id, code: serviceRequests.code })
            .from(serviceRequests)
            .where(inArray(serviceRequests.id, requestIds))
        : [],
      orderIds.length
        ? db.select({ id: orders.id, code: orders.code }).from(orders).where(inArray(orders.id, orderIds))
        : [],
    ]);
    return new Map([...requestCodes, ...orderCodes].map((r) => [r.id, r.code]));
  }

  private paymentDTO(p: BillingPayment): PaymentDTO {
    return {
      id: p.id,
      amount: p.amount,
      currency: p.currency,
      method: p.method,
      status: p.status,
      reference: p.reference,
      phone: p.phone,
      note: p.note,
      createdAt: p.createdAt.toISOString(),
      confirmedAt: p.confirmedAt?.toISOString() ?? null,
    };
  }

  async summary(provider: Provider): Promise<BillingSummaryDTO> {
    const { charges, payments } = await this.ledger(provider.id);
    const { balance, payBy, standing } = this.assess(provider, charges, payments);
    const recent = charges.slice(0, 50);
    const codes = await this.references(recent);
    const monthStart = startOfMonth();

    const charge = (c: BillingCharge): ChargeDTO => ({
      id: c.id,
      kind: c.kind,
      amount: c.amount,
      currency: c.currency,
      description: c.description,
      reference: codes.get(c.requestId ?? c.orderId ?? '') ?? null,
      periodStart: c.periodStart?.toISOString() ?? null,
      periodEnd: c.periodEnd?.toISOString() ?? null,
      createdAt: c.createdAt.toISOString(),
    });

    return {
      plan: this.plan(),
      standing,
      balance,
      trialEndsAt: provider.trialEndsAt?.toISOString() ?? null,
      nextRenewalAt: provider.status === 'approved' ? (provider.billingRenewsAt?.toISOString() ?? null) : null,
      payBy: payBy?.toISOString() ?? null,
      feesThisMonth: charges
        .filter((c) => c.kind === 'service_fee' && c.createdAt >= monthStart)
        .reduce((sum, c) => sum + c.amount, 0),
      collectedThisMonth: -charges
        .filter((c) => c.kind === 'collection' && c.createdAt >= monthStart)
        .reduce((sum, c) => sum + c.amount, 0),
      charges: recent.map(charge),
      payments: payments.slice(0, 20).map((p) => this.paymentDTO(p)),
      instructions: {
        mode: this.ctx.config.payments.driver === 'mtn_momo' ? 'mobile_money' : this.ctx.config.payments.driver,
        merchantCode: this.ctx.config.payments.merchantCode,
        accountReference: this.accountReference(provider.id),
      },
    };
  }

  /**
   * Keeps the overdue marker on the provider in step with the ledger. Overdue
   * businesses are taken offline and stop receiving jobs and orders until they pay.
   */
  async refreshStanding(providerId: string) {
    const { db, push, realtime } = this.ctx;
    const provider = await db.query.providers.findFirst({ where: eq(providers.id, providerId) });
    if (!provider) return;
    const { charges, payments } = await this.ledger(providerId);
    const { standing, payBy, balance } = this.assess(provider, charges, payments);
    const overdueSince = standing === 'overdue' ? payBy : null;
    if (Boolean(overdueSince) === Boolean(provider.billingOverdueSince)) return;

    await db
      .update(providers)
      .set({ billingOverdueSince: overdueSince, ...(overdueSince ? { isOnline: false } : {}) })
      .where(eq(providers.id, providerId));

    await push.notifyUsers(
      [provider.ownerId],
      overdueSince
        ? {
            title: 'Your Okoa balance is overdue',
            body: `Pay ${formatMoney(balance, this.ctx.config.billing.currency)} to start receiving jobs and orders again.`,
            data: { type: 'billing' },
          }
        : {
            title: 'Payment received',
            body: 'Your account is up to date. You can go online again.',
            data: { type: 'billing' },
          },
    );
    // The partner app reloads its profile on this event.
    realtime.toUser(provider.ownerId, 'provider:status', { status: provider.status, reason: provider.statusReason });
  }

  /** Raises the monthly subscription for every approved business whose period has rolled over. */
  async renewSubscriptions(now = new Date()) {
    const { db, config } = this.ctx;
    const { monthlyFee, currency } = config.billing;
    const due = await db
      .select()
      .from(providers)
      .where(
        and(
          eq(providers.status, 'approved'),
          isNotNull(providers.billingRenewsAt),
          lte(providers.billingRenewsAt, now),
        ),
      )
      .limit(500);

    for (const p of due) {
      let start = p.billingRenewsAt!;
      while (start <= now) {
        const end = addMonths(start, 1);
        if (monthlyFee > 0) {
          await db
            .insert(billingCharges)
            .values({
              providerId: p.id,
              kind: 'subscription',
              amount: monthlyFee,
              currency,
              description: `Subscription, ${dateLabel(start)} to ${dateLabel(end)}`,
              periodStart: start,
              periodEnd: end,
            })
            .onConflictDoNothing();
        }
        start = end;
      }
      await db.update(providers).set({ billingRenewsAt: start }).where(eq(providers.id, p.id));
    }
    return due.length;
  }

  async sweep() {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      await this.renewSubscriptions();
      const owing = await this.ctx.db
        .select({ id: providers.id })
        .from(providers)
        .where(or(isNotNull(providers.billingOverdueSince), sql`${this.chargedSql} > ${this.paidSql}`));
      for (const p of owing) await this.refreshStanding(p.id);
    } finally {
      this.sweeping = false;
    }
  }

  start(intervalMs = 10 * 60_000) {
    if (this.timer) return;
    const run = () => this.sweep().catch((err) => this.ctx.log.error({ err }, 'billing sweep failed'));
    void run();
    this.timer = setInterval(run, intervalMs);
    this.timer.unref();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /* ---------- Payments ---------- */

  /**
   * A partner paying their Okoa bill from the app. With in-app payments they
   * approve a prompt on their phone; with manual payments the intent is
   * recorded and finance matches the money when it arrives.
   */
  async pay(provider: Provider, amount: number, phone: string): Promise<BillingPayResultDTO> {
    const normalized = normalizePhone(phone);
    if (!normalized) throw new AppError(422, 'invalid_phone', 'Enter the mobile money number you are paying from');

    if (this.ctx.config.payments.driver === 'manual') {
      await this.ctx.db.insert(billingPayments).values({
        providerId: provider.id,
        amount,
        currency: this.ctx.config.billing.currency,
        method: 'mobile_money',
        status: 'pending',
        reference: paymentReference(),
        phone: normalized,
      });
      return { billing: await this.summaryFor(provider.id), payment: null };
    }

    const payment = await this.payments.request({
      userId: provider.ownerId,
      purpose: 'partner_billing',
      amount,
      phone: normalized,
      description: `Okoa bill, ${this.accountReference(provider.id)}`,
      providerId: provider.id,
    });
    return { billing: await this.summaryFor(provider.id), payment: this.payments.dto(payment) };
  }

  private async loadProvider(id: string) {
    const provider = await this.ctx.db.query.providers.findFirst({ where: eq(providers.id, id) });
    if (!provider) throw notFound('Provider');
    return provider;
  }

  async summaryFor(providerId: string) {
    return this.summary(await this.loadProvider(providerId));
  }

  async recordPayment(staffId: string, providerId: string, input: AdminPaymentInput) {
    await this.loadProvider(providerId);
    await this.ctx.db.transaction(async (tx) => {
      const [payment] = await tx
        .insert(billingPayments)
        .values({
          providerId,
          amount: input.amount,
          currency: this.ctx.config.billing.currency,
          method: input.method,
          status: 'confirmed',
          reference: input.reference,
          note: input.note ?? null,
          recordedBy: staffId,
          confirmedBy: staffId,
          confirmedAt: new Date(),
        })
        .returning();
      await tx.insert(auditLogs).values({
        staffId,
        action: 'billing.payment_recorded',
        entityType: 'provider',
        entityId: providerId,
        note: input.note ?? null,
        meta: { paymentId: payment!.id, amount: input.amount, method: input.method, reference: input.reference },
      });
    });
    await this.refreshStanding(providerId);
    return this.summaryFor(providerId);
  }

  async decidePayment(staffId: string, paymentId: string, decision: 'confirm' | 'fail', note: string | null) {
    const { db } = this.ctx;
    const [payment] = await db
      .update(billingPayments)
      .set({
        status: decision === 'confirm' ? 'confirmed' : 'failed',
        confirmedBy: staffId,
        confirmedAt: decision === 'confirm' ? new Date() : null,
        ...(note ? { note } : {}),
      })
      .where(and(eq(billingPayments.id, paymentId), eq(billingPayments.status, 'pending')))
      .returning();
    if (!payment) {
      const exists = await db.query.billingPayments.findFirst({ where: eq(billingPayments.id, paymentId) });
      if (!exists) throw notFound('Payment');
      throw conflict('payment_settled', 'This payment has already been confirmed or rejected');
    }

    await db.insert(auditLogs).values({
      staffId,
      action: decision === 'confirm' ? 'billing.payment_confirmed' : 'billing.payment_failed',
      entityType: 'provider',
      entityId: payment.providerId,
      note,
      meta: { paymentId, amount: payment.amount, reference: payment.reference },
    });
    await this.refreshStanding(payment.providerId);
    return this.summaryFor(payment.providerId);
  }

  /** Money finance sent to a partner from what drivers paid them in the app. */
  async recordPayout(staffId: string, providerId: string, input: AdminPayoutInput) {
    const provider = await this.loadProvider(providerId);
    const { charges, payments } = await this.ledger(providerId);
    const { balance } = this.assess(provider, charges, payments);
    if (input.amount > -balance) {
      throw new AppError(
        422,
        'payout_too_large',
        balance < 0
          ? `Okoa owes this partner ${formatMoney(-balance, this.ctx.config.billing.currency)}. Pay out no more than that.`
          : 'Okoa does not owe this partner anything',
      );
    }
    await this.ctx.db.transaction(async (tx) => {
      await tx.insert(billingCharges).values({
        providerId,
        kind: 'payout',
        amount: input.amount,
        currency: this.ctx.config.billing.currency,
        description: `Payout by ${input.method.replace('_', ' ')}, ref. ${input.reference}`,
        createdBy: staffId,
      });
      await tx.insert(auditLogs).values({
        staffId,
        action: 'billing.payout_recorded',
        entityType: 'provider',
        entityId: providerId,
        note: input.note ?? null,
        meta: { amount: input.amount, method: input.method, reference: input.reference },
      });
    });
    await this.refreshStanding(providerId);
    return this.summaryFor(providerId);
  }

  /** Credits (negative) or one-off charges entered by an admin, e.g. to waive a fee. */
  async adjust(staffId: string, providerId: string, amount: number, description: string) {
    await this.loadProvider(providerId);
    await this.ctx.db.transaction(async (tx) => {
      await tx.insert(billingCharges).values({
        providerId,
        kind: 'adjustment',
        amount,
        currency: this.ctx.config.billing.currency,
        description,
        createdBy: staffId,
      });
      await tx.insert(auditLogs).values({
        staffId,
        action: 'billing.adjusted',
        entityType: 'provider',
        entityId: providerId,
        note: description,
        meta: { amount },
      });
    });
    await this.refreshStanding(providerId);
    return this.summaryFor(providerId);
  }

  /* ---------- Console ---------- */

  async overview(): Promise<AdminBillingOverviewDTO> {
    const { db, config } = this.ctx;
    const monthStart = startOfMonth();
    const balance = sql<number>`(${this.chargedSql} - ${this.paidSql})::int`;
    const [[outstanding], [collected], monthly, [overdue], pending, owed, refundsDue] = await Promise.all([
      db
        .select({
          n: sql<number>`coalesce(sum(greatest(${this.chargedSql} - ${this.paidSql}, 0)), 0)::int`,
          owed: sql<number>`coalesce(sum(greatest(${this.paidSql} - ${this.chargedSql}, 0)), 0)::int`,
        })
        .from(providers),
      db
        .select({ n: sql<number>`coalesce(sum(${billingPayments.amount}), 0)::int` })
        .from(billingPayments)
        .where(and(eq(billingPayments.status, 'confirmed'), gte(billingPayments.confirmedAt, monthStart))),
      db
        .select({ kind: billingCharges.kind, n: sql<number>`coalesce(sum(${billingCharges.amount}), 0)::int` })
        .from(billingCharges)
        .where(gte(billingCharges.createdAt, monthStart))
        .groupBy(billingCharges.kind),
      db.select({ n: count() }).from(providers).where(isNotNull(providers.billingOverdueSince)),
      db
        .select({ payment: billingPayments, businessName: providers.businessName })
        .from(billingPayments)
        .innerJoin(providers, eq(providers.id, billingPayments.providerId))
        .where(eq(billingPayments.status, 'pending'))
        .orderBy(billingPayments.createdAt)
        .limit(50),
      db
        .select({ provider: providers, ownerPhone: users.phone, balance })
        .from(providers)
        .innerJoin(users, eq(users.id, providers.ownerId))
        .where(sql`${balance} < 0`)
        .orderBy(balance)
        .limit(50),
      this.payments.refundsDue(),
    ]);
    const payoutsDue: PayoutDueDTO[] = owed.map(({ provider, ownerPhone, balance }) => ({
      providerId: provider.id,
      businessName: provider.businessName,
      amount: -balance,
      payoutPhone: provider.contactPhone ?? ownerPhone,
    }));

    const monthlyOf = (kind: string) => monthly.find((m) => m.kind === kind)?.n ?? 0;
    return {
      currency: config.billing.currency,
      outstanding: outstanding?.n ?? 0,
      owedToPartners: outstanding?.owed ?? 0,
      payoutsDue,
      refundsDue,
      collectedThisMonth: collected?.n ?? 0,
      feesThisMonth: monthlyOf('service_fee'),
      subscriptionsThisMonth: monthlyOf('subscription'),
      overdueProviders: overdue?.n ?? 0,
      pendingPayments: pending.map(({ payment, businessName }) => ({
        ...this.paymentDTO(payment),
        providerId: payment.providerId,
        businessName,
      })),
    };
  }

  async accounts(q: {
    standing?: BillingStanding;
    q?: string;
    page: number;
    pageSize: number;
  }): Promise<Paginated<AdminBillingRowDTO>> {
    const { db } = this.ctx;
    const balance = sql<number>`(${this.chargedSql} - ${this.paidSql})::int`;
    const lastPayment = sql<Date | null>`(select max(y.confirmed_at) from ${billingPayments} y where y.provider_id = ${providers.id} and y.status = 'confirmed')`;
    const pending = sql<number>`(select count(*) from ${billingPayments} y where y.provider_id = ${providers.id} and y.status = 'pending')::int`;

    const standingSql: Record<BillingStanding, SQL> = {
      overdue: sql`${providers.billingOverdueSince} is not null`,
      due: sql`${providers.billingOverdueSince} is null and ${balance} > 0`,
      trial: sql`${providers.billingOverdueSince} is null and ${balance} <= 0 and ${providers.trialEndsAt} > now()`,
      active: sql`${providers.billingOverdueSince} is null and ${balance} <= 0 and (${providers.trialEndsAt} is null or ${providers.trialEndsAt} <= now())`,
    };

    const filters: (SQL | undefined)[] = [
      or(inArray(providers.status, ['approved', 'suspended']), isNotNull(providers.trialEndsAt)),
      q.standing ? standingSql[q.standing] : undefined,
    ];
    if (q.q) {
      const term = `%${q.q.replace(/[%_]/g, '')}%`;
      filters.push(or(ilike(providers.businessName, term), ilike(users.phone, term)));
    }
    const where = and(...filters);

    const [rows, [total]] = await Promise.all([
      db
        .select({ provider: providers, ownerPhone: users.phone, balance, lastPayment, pending })
        .from(providers)
        .innerJoin(users, eq(users.id, providers.ownerId))
        .where(where)
        .orderBy(sql`${providers.billingOverdueSince} is null`, desc(balance), providers.businessName)
        .limit(q.pageSize)
        .offset((q.page - 1) * q.pageSize),
      db.select({ n: count() }).from(providers).innerJoin(users, eq(users.id, providers.ownerId)).where(where),
    ]);

    const now = new Date();
    return {
      items: rows.map(({ provider: p, ownerPhone, balance, lastPayment, pending }) => ({
        providerId: p.id,
        businessName: p.businessName,
        type: p.type,
        ownerPhone,
        standing: p.billingOverdueSince
          ? 'overdue'
          : balance > 0
            ? 'due'
            : p.trialEndsAt && p.trialEndsAt > now
              ? 'trial'
              : 'active',
        balance,
        trialEndsAt: p.trialEndsAt?.toISOString() ?? null,
        nextRenewalAt: p.status === 'approved' ? (p.billingRenewsAt?.toISOString() ?? null) : null,
        lastPaymentAt: lastPayment ? new Date(lastPayment).toISOString() : null,
        pendingPayments: pending,
      })),
      total: total?.n ?? 0,
      page: q.page,
      pageSize: q.pageSize,
    };
  }
}
