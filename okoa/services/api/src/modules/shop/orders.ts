import {
  canCustomerCancelOrder,
  canProviderMoveOrder,
  distanceMeters,
  formatMoney,
  isOpenOrder,
  maskPhone,
  OPEN_ORDER_STATUSES,
  ORDER_PAYMENT_WINDOW_MINUTES,
  serviceFee,
  SHOP_OPEN_ORDER_STATUSES,
  type AdminOrderRowDTO,
  type CreateOrderInput,
  type OrderDTO,
  type OrderLineDTO,
  type OrderStatus,
  type OrderStatusInput,
  type Paginated,
} from '@okoa/shared';
import { and, count, desc, eq, inArray, isNotNull, isNull, lt, notInArray, or, sql } from 'drizzle-orm';
import type { AppContext } from '../../context';
import { catalogItems, orders, providers, users, type MobilePayment, type Order } from '../../db/schema';
import { orderCode } from '../../lib/crypto';
import { AppError, conflict, notFound } from '../../lib/errors';
import { isUniqueViolation } from '../../lib/pg';
import type { BillingService } from '../billing/service';
import type { PaymentService } from '../payments/service';
import { photoUrl, ratesOf, toProviderSummary } from '../providers/mappers';

type Viewer = 'customer' | 'provider' | 'admin';

/** Orders a shop has not answered within a day are cancelled so the customer can look elsewhere. */
const UNANSWERED_ORDER_HOURS = 24;

const STATUS_TIMESTAMP: Partial<Record<OrderStatus, keyof Order>> = {
  accepted: 'acceptedAt',
  ready: 'readyAt',
  completed: 'completedAt',
  declined: 'cancelledAt',
};

const CUSTOMER_MESSAGES: Partial<Record<OrderStatus, (o: Order, shop: string) => { title: string; body: string }>> = {
  accepted: (o, shop) => ({ title: 'Order confirmed', body: `${shop} confirmed ${o.code}.` }),
  ready: (o, shop) => ({ title: 'Ready for you', body: `${o.code} is ready at ${shop}.` }),
  out_for_delivery: (o) => ({ title: 'On the way', body: `${o.code} is out for delivery.` }),
  completed: (o, shop) => ({ title: 'Order completed', body: `Thanks for ordering from ${shop}.` }),
  declined: (o, shop) => ({
    title: 'Order declined',
    body: `${shop} could not take ${o.code}${o.reason ? `: ${o.reason}` : '.'}${paidInApp(o) ? ' Your payment will be refunded.' : ''}`,
  }),
};

function paidInApp(o: Order) {
  return o.paymentMethod === 'mobile_money' && o.paidAt !== null;
}

/** Orders paid with mobile money only reach the shop once the money is in. */
function reachedShop(o: Order) {
  return o.paymentMethod === 'cash' || o.paidAt !== null;
}

const shopCanSee = or(eq(orders.paymentMethod, 'cash'), isNotNull(orders.paidAt));

export function orderSummary(lines: OrderLineDTO[]) {
  const [first, ...rest] = lines;
  if (!first) return '';
  const head = `${first.quantity} × ${first.name}`;
  return rest.length ? `${head} and ${rest.length} more` : head;
}

export class OrderService {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly ctx: AppContext,
    private readonly billing: BillingService,
    private readonly payments: PaymentService,
  ) {
    payments.on('order', {
      onSuccess: (payment) => this.onPaid(payment),
      onFailure: async (payment) => {
        if (payment.orderId) await this.publish(await this.load(payment.orderId));
      },
    });
  }

  private async load(id: string) {
    const order = await this.ctx.db.query.orders.findFirst({ where: eq(orders.id, id) });
    if (!order) throw notFound('Order');
    return order;
  }

  async toDTO(o: Order, viewer: Viewer): Promise<OrderDTO> {
    const { db, storage } = this.ctx;
    const [provider, customer] = await Promise.all([
      db.query.providers.findFirst({ where: eq(providers.id, o.providerId) }),
      viewer === 'customer' ? null : db.query.users.findFirst({ where: eq(users.id, o.customerId) }),
    ]);
    if (!provider) throw notFound('Shop');
    const payment =
      viewer !== 'provider' && o.paymentMethod === 'mobile_money'
        ? await this.payments.latest({ orderId: o.id })
        : null;

    return {
      id: o.id,
      code: o.code,
      status: o.status,
      fulfilment: o.fulfilment,
      lines: o.lines,
      subtotal: o.subtotal,
      deliveryFee: o.deliveryFee,
      total: o.total,
      currency: o.currency,
      notes: o.notes,
      delivery: o.deliveryLocation ? { location: o.deliveryLocation, address: o.deliveryAddress } : null,
      vehicle: o.vehicle ?? null,
      provider: {
        ...toProviderSummary(provider, await photoUrl(storage, provider)),
        address: provider.address,
        location: provider.location,
      },
      customer: customer
        ? customer.deletedAt
          ? { name: 'Deleted account', phone: '' }
          : {
              name: customer.fullName,
              phone: viewer === 'admin' || isOpenOrder(o.status) ? customer.phone : maskPhone(customer.phone),
            }
        : null,
      serviceFee: viewer === 'customer' ? null : o.serviceFee,
      paymentMethod: o.paymentMethod,
      paidAt: o.paidAt?.toISOString() ?? null,
      payment: payment ? this.payments.dto(payment) : null,
      reason: o.reason,
      createdAt: o.createdAt.toISOString(),
      acceptedAt: o.acceptedAt?.toISOString() ?? null,
      completedAt: o.completedAt?.toISOString() ?? null,
      cancelledAt: o.cancelledAt?.toISOString() ?? null,
    };
  }

  private async publish(o: Order) {
    const { realtime } = this.ctx;
    realtime.toUser(o.customerId, 'order:updated', await this.toDTO(o, 'customer'));
    if (reachedShop(o)) realtime.toProvider(o.providerId, 'order:updated', await this.toDTO(o, 'provider'));
  }

  private async notifyShop(o: Order) {
    const provider = await this.ctx.db.query.providers.findFirst({ where: eq(providers.id, o.providerId) });
    if (!provider) return;
    await this.ctx.push.notifyUsers([provider.ownerId], {
      title: 'New order',
      body: `${orderSummary(o.lines)} · ${formatMoney(o.total, o.currency)}${paidInApp(o) ? ' · paid' : ''}`,
      data: { type: 'order', orderId: o.id },
      channelId: 'jobs',
    });
  }

  private async refundIfPaid(o: Order, why: string) {
    if (!paidInApp(o)) return;
    const payment = await this.payments.latest({ orderId: o.id });
    if (payment) await this.payments.refund(payment, why);
  }

  /** The driver approved the payment: the order now goes to the shop. */
  private async onPaid(payment: MobilePayment) {
    if (!payment.orderId) return;
    const [placed] = await this.ctx.db
      .update(orders)
      .set({ status: 'placed', paidAt: payment.completedAt ?? new Date() })
      .where(
        and(eq(orders.id, payment.orderId), eq(orders.status, 'awaiting_payment'), eq(orders.total, payment.amount)),
      )
      .returning();
    if (!placed) {
      // The order was cancelled or timed out while the driver was approving.
      await this.payments.refund(payment, 'order no longer awaiting payment');
      await this.publish(await this.load(payment.orderId));
      return;
    }
    await this.publish(placed);
    await this.notifyShop(placed);
  }

  private async requestPayment(o: Order, phone?: string | null) {
    return this.payments.request({
      userId: o.customerId,
      purpose: 'order',
      amount: o.total,
      phone: await this.payments.payerPhone(o.customerId, phone),
      description: `Okoa order ${o.code}`,
      orderId: o.id,
      providerId: o.providerId,
    });
  }

  /* ---------- Customer ---------- */

  async create(customerId: string, input: CreateOrderInput): Promise<OrderDTO> {
    const { db, config } = this.ctx;
    const ids = input.lines.map((l) => l.itemId);
    if (new Set(ids).size !== ids.length) {
      throw new AppError(422, 'duplicate_items', 'Each item can only appear once in an order');
    }

    const items = await db
      .select()
      .from(catalogItems)
      .where(and(inArray(catalogItems.id, ids), eq(catalogItems.isActive, true), isNull(catalogItems.archivedAt)));
    if (items.length !== ids.length) {
      throw conflict('item_unavailable', 'Something in your order is no longer available');
    }
    if (new Set(items.map((i) => i.providerId)).size > 1) {
      throw new AppError(422, 'one_shop_per_order', 'Order from one shop at a time');
    }

    const provider = await db.query.providers.findFirst({ where: eq(providers.id, items[0]!.providerId) });
    if (!provider || provider.status !== 'approved' || provider.billingOverdueSince) {
      throw conflict('shop_unavailable', 'This shop is not taking orders right now');
    }
    if (provider.ownerId === customerId) throw conflict('own_shop', 'You cannot order from your own shop');
    if (input.payment === 'mobile_money' && !this.payments.inApp) {
      throw conflict('payments_unavailable', 'Paying in the app is not available yet. Choose to pay in cash.');
    }
    const phone = input.payment === 'mobile_money' ? await this.payments.payerPhone(customerId, input.phone) : null;

    const lines: OrderLineDTO[] = input.lines.map(({ itemId, quantity, fitting }) => {
      const item = items.find((i) => i.id === itemId)!;
      if (item.stock !== null && item.stock < quantity) {
        throw conflict(
          'out_of_stock',
          item.stock === 0 ? `${item.name} is out of stock` : `Only ${item.stock} of ${item.name} left`,
        );
      }
      if (fitting && item.fittingPrice === null) {
        throw new AppError(422, 'no_fitting', `${provider.businessName} does not fit ${item.name}`);
      }
      const fittingPrice = fitting ? item.fittingPrice : null;
      return {
        itemId,
        name: item.name,
        kind: item.kind,
        unitPrice: item.price,
        quantity,
        fitting: fittingPrice,
        total: (item.price + (fittingPrice ?? 0)) * quantity,
      };
    });

    let deliveryFee = 0;
    if (input.fulfilment === 'delivery') {
      const fee = ratesOf(provider).orderDelivery;
      if (!fee) throw conflict('no_delivery', 'This shop does not deliver. Choose to collect instead.');
      const delivery = input.delivery!.location;
      if (provider.location && distanceMeters(provider.location, delivery) > provider.serviceRadiusKm * 1000) {
        throw conflict('too_far', `This shop delivers within ${provider.serviceRadiusKm} km`);
      }
      deliveryFee = fee;
    }

    const subtotal = lines.reduce((sum, l) => sum + l.total, 0);
    let created: Order | undefined;
    for (let attempt = 0; attempt < 3 && !created; attempt++) {
      try {
        [created] = await db
          .insert(orders)
          .values({
            code: orderCode(),
            customerId,
            providerId: provider.id,
            fulfilment: input.fulfilment,
            lines,
            subtotal,
            deliveryFee,
            total: subtotal + deliveryFee,
            currency: config.billing.currency,
            status: input.payment === 'mobile_money' ? 'awaiting_payment' : 'placed',
            paymentMethod: input.payment,
            notes: input.notes ?? null,
            deliveryLocation: input.fulfilment === 'delivery' ? input.delivery!.location : null,
            deliveryAddress: input.fulfilment === 'delivery' ? (input.delivery!.address ?? null) : null,
            vehicle: input.vehicle ? { ...input.vehicle, color: input.vehicle.color ?? null } : null,
          })
          .returning();
      } catch (err) {
        if (!isUniqueViolation(err, 'orders_code_unique')) throw err;
      }
    }
    if (!created) throw new Error('Could not allocate an order code');

    if (created.status === 'awaiting_payment') {
      // A failed first attempt leaves the order waiting; the driver can try again.
      await this.requestPayment(created, phone);
      return this.toDTO(await this.load(created.id), 'customer');
    }
    await this.publish(created);
    await this.notifyShop(created);
    return this.toDTO(created, 'customer');
  }

  async retryPayment(customerId: string, id: string, phone?: string | null) {
    const order = await this.load(id);
    if (order.customerId !== customerId) throw notFound('Order');
    if (order.status !== 'awaiting_payment') {
      throw conflict('not_awaiting_payment', 'This order is not waiting for a payment');
    }
    await this.requestPayment(order, phone);
    return this.toDTO(await this.load(id), 'customer');
  }

  async listForCustomer(customerId: string, scope: 'open' | 'history') {
    const rows = await this.ctx.db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.customerId, customerId),
          scope === 'open'
            ? inArray(orders.status, OPEN_ORDER_STATUSES)
            : notInArray(orders.status, OPEN_ORDER_STATUSES),
        ),
      )
      .orderBy(desc(orders.createdAt))
      .limit(50);
    return Promise.all(rows.map((o) => this.toDTO(o, 'customer')));
  }

  async getForCustomer(customerId: string, id: string) {
    const order = await this.load(id);
    if (order.customerId !== customerId) throw notFound('Order');
    return this.toDTO(order, 'customer');
  }

  async cancelByCustomer(customerId: string, id: string, reason: string | null) {
    const order = await this.load(id);
    if (order.customerId !== customerId) throw notFound('Order');
    if (!canCustomerCancelOrder(order.status)) {
      throw conflict('cannot_cancel', 'This order is on its way or ready. Call the shop to change it.');
    }
    const [updated] = await this.ctx.db
      .update(orders)
      .set({ status: 'cancelled', cancelledAt: new Date(), cancelledBy: 'customer', reason })
      .where(and(eq(orders.id, id), inArray(orders.status, ['awaiting_payment', 'placed', 'accepted'])))
      .returning();
    if (!updated) throw conflict('stale_status', 'This order has already moved on');

    await this.refundIfPaid(updated, 'cancelled by the customer');
    await this.publish(updated);
    if (order.status === 'awaiting_payment') return this.toDTO(updated, 'customer');
    const provider = await this.ctx.db.query.providers.findFirst({ where: eq(providers.id, updated.providerId) });
    if (provider) {
      await this.ctx.push.notifyUsers([provider.ownerId], {
        title: 'Order cancelled',
        body: `The customer cancelled ${updated.code}.`,
        data: { type: 'order', orderId: updated.id },
      });
    }
    return this.toDTO(updated, 'customer');
  }

  /* ---------- Shop ---------- */

  async listForProvider(providerId: string, scope: 'open' | 'history') {
    const rows = await this.ctx.db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.providerId, providerId),
          shopCanSee,
          scope === 'open'
            ? inArray(orders.status, SHOP_OPEN_ORDER_STATUSES)
            : notInArray(orders.status, OPEN_ORDER_STATUSES),
        ),
      )
      .orderBy(scope === 'open' ? orders.createdAt : desc(orders.createdAt))
      .limit(50);
    return Promise.all(rows.map((o) => this.toDTO(o, 'provider')));
  }

  async getForProvider(providerId: string, id: string) {
    const order = await this.load(id);
    if (order.providerId !== providerId || !reachedShop(order)) throw notFound('Order');
    return this.toDTO(order, 'provider');
  }

  async advance(providerId: string, id: string, input: OrderStatusInput) {
    const { db, config } = this.ctx;
    const order = await this.load(id);
    if (order.providerId !== providerId) throw notFound('Order');
    const to = input.status;
    if (!canProviderMoveOrder(order.status, to, order.fulfilment)) {
      throw new AppError(
        409,
        'invalid_transition',
        `An order that is ${order.status.replace(/_/g, ' ')} cannot be marked ${to.replace(/_/g, ' ')}`,
      );
    }

    const patch: Partial<typeof orders.$inferInsert> = { status: to };
    const stamp = STATUS_TIMESTAMP[to];
    if (stamp) Object.assign(patch, { [stamp]: new Date() });
    if (to === 'declined') {
      patch.reason = input.reason ?? null;
      patch.cancelledBy = 'provider';
    }
    const fee = to === 'completed' ? serviceFee(order.subtotal, config.billing.orderFeePercent) : 0;
    if (to === 'completed') patch.serviceFee = fee;

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(orders)
        .set(patch)
        .where(and(eq(orders.id, id), eq(orders.status, order.status)))
        .returning();
      if (!row) return undefined;
      if (to === 'completed') {
        for (const line of order.lines) {
          await tx
            .update(catalogItems)
            .set({ stock: sql`greatest(${catalogItems.stock} - ${line.quantity}, 0)` })
            .where(and(eq(catalogItems.id, line.itemId), sql`${catalogItems.stock} is not null`));
        }
        await this.billing.chargeServiceFee(tx, {
          providerId,
          orderId: id,
          amount: fee,
          description: `Service fee, shop order ${order.code}`,
        });
        if (paidInApp(order)) {
          await this.billing.creditCollection(tx, {
            providerId,
            orderId: id,
            amount: order.total,
            description: `Paid in the app, shop order ${order.code}`,
          });
        }
      }
      return row;
    });
    if (!updated) throw conflict('stale_status', 'This order was updated elsewhere. Refresh and try again.');

    if (to === 'declined') await this.refundIfPaid(updated, 'declined by the shop');
    await this.publish(updated);
    const message = CUSTOMER_MESSAGES[to];
    if (message) {
      const provider = await db.query.providers.findFirst({ where: eq(providers.id, providerId) });
      await this.ctx.push.notifyUsers([updated.customerId], {
        ...message(updated, provider?.businessName ?? 'The shop'),
        data: { type: 'order', orderId: updated.id },
      });
    }
    return this.toDTO(updated, 'provider');
  }

  /* ---------- Housekeeping ---------- */

  async expireUnanswered(now = new Date()) {
    const cutoff = new Date(now.getTime() - UNANSWERED_ORDER_HOURS * 60 * 60 * 1000);
    const expired = await this.ctx.db
      .update(orders)
      .set({
        status: 'cancelled',
        cancelledAt: now,
        cancelledBy: 'system',
        reason: 'The shop did not respond in time',
      })
      .where(and(eq(orders.status, 'placed'), lt(sql`coalesce(${orders.paidAt}, ${orders.createdAt})`, cutoff)))
      .returning();
    for (const o of expired) {
      await this.refundIfPaid(o, 'the shop did not respond');
      await this.publish(o);
      await this.ctx.push.notifyUsers([o.customerId], {
        title: 'Order cancelled',
        body: `The shop did not confirm ${o.code} in time.${paidInApp(o) ? ' Your payment will be refunded.' : ''} Try another shop nearby.`,
        data: { type: 'order', orderId: o.id },
      });
    }
    return expired.length;
  }

  /** Orders whose payment was never approved are dropped; the shop never saw them. */
  async expireUnpaid(now = new Date()) {
    const cutoff = new Date(now.getTime() - ORDER_PAYMENT_WINDOW_MINUTES * 60_000);
    const expired = await this.ctx.db
      .update(orders)
      .set({ status: 'cancelled', cancelledAt: now, cancelledBy: 'system', reason: 'The payment was not completed' })
      .where(and(eq(orders.status, 'awaiting_payment'), lt(orders.createdAt, cutoff)))
      .returning();
    for (const o of expired) await this.publish(o);
    return expired.length;
  }

  async sweep(now = new Date()) {
    await this.expireUnpaid(now);
    await this.expireUnanswered(now);
  }

  start(intervalMs = 5 * 60_000) {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.sweep().catch((err) => this.ctx.log.error({ err }, 'order sweep failed'));
    }, intervalMs);
    this.timer.unref();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /* ---------- Console ---------- */

  async listForAdmin(q: {
    status?: OrderStatus;
    page: number;
    pageSize: number;
  }): Promise<Paginated<AdminOrderRowDTO>> {
    const { db } = this.ctx;
    const where = q.status ? eq(orders.status, q.status) : undefined;
    const [rows, [total]] = await Promise.all([
      db
        .select({ o: orders, customerPhone: users.phone, providerName: providers.businessName })
        .from(orders)
        .innerJoin(users, eq(users.id, orders.customerId))
        .innerJoin(providers, eq(providers.id, orders.providerId))
        .where(where)
        .orderBy(desc(orders.createdAt))
        .limit(q.pageSize)
        .offset((q.page - 1) * q.pageSize),
      db.select({ n: count() }).from(orders).where(where),
    ]);
    return {
      items: rows.map(({ o, customerPhone, providerName }) => ({
        id: o.id,
        code: o.code,
        status: o.status,
        fulfilment: o.fulfilment,
        customerPhone,
        providerName,
        summary: orderSummary(o.lines),
        total: o.total,
        serviceFee: o.serviceFee,
        paymentMethod: o.paymentMethod,
        paidAt: o.paidAt?.toISOString() ?? null,
        createdAt: o.createdAt.toISOString(),
      })),
      total: total?.n ?? 0,
      page: q.page,
      pageSize: q.pageSize,
    };
  }
}
