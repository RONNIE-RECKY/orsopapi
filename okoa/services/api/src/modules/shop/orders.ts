import {
  canCustomerCancelOrder,
  canProviderMoveOrder,
  distanceMeters,
  formatMoney,
  OPEN_ORDER_STATUSES,
  serviceFee,
  type AdminOrderRowDTO,
  type CreateOrderInput,
  type OrderDTO,
  type OrderLineDTO,
  type OrderStatus,
  type OrderStatusInput,
  type Paginated,
} from '@okoa/shared';
import { and, count, desc, eq, inArray, isNull, lt, notInArray, sql } from 'drizzle-orm';
import type { AppContext } from '../../context';
import { catalogItems, orders, providers, users, type Order } from '../../db/schema';
import { orderCode } from '../../lib/crypto';
import { AppError, conflict, notFound } from '../../lib/errors';
import { isUniqueViolation } from '../../lib/pg';
import type { BillingService } from '../billing/service';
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
    body: `${shop} could not take ${o.code}${o.reason ? `: ${o.reason}` : '.'}`,
  }),
};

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
  ) {}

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
      customer: customer ? { name: customer.fullName, phone: customer.phone } : null,
      serviceFee: viewer === 'customer' ? null : o.serviceFee,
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
    realtime.toProvider(o.providerId, 'order:updated', await this.toDTO(o, 'provider'));
  }

  /* ---------- Customer ---------- */

  async create(customerId: string, input: CreateOrderInput): Promise<OrderDTO> {
    const { db, config, push } = this.ctx;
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

    const lines: OrderLineDTO[] = input.lines.map(({ itemId, quantity }) => {
      const item = items.find((i) => i.id === itemId)!;
      if (item.stock !== null && item.stock < quantity) {
        throw conflict(
          'out_of_stock',
          item.stock === 0 ? `${item.name} is out of stock` : `Only ${item.stock} of ${item.name} left`,
        );
      }
      return {
        itemId,
        name: item.name,
        kind: item.kind,
        unitPrice: item.price,
        quantity,
        total: item.price * quantity,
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

    await this.publish(created);
    await push.notifyUsers([provider.ownerId], {
      title: 'New order',
      body: `${orderSummary(lines)} · ${formatMoney(created.total, created.currency)}`,
      data: { type: 'order', orderId: created.id },
      channelId: 'jobs',
    });
    return this.toDTO(created, 'customer');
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
      .where(and(eq(orders.id, id), inArray(orders.status, ['placed', 'accepted'])))
      .returning();
    if (!updated) throw conflict('stale_status', 'This order has already moved on');

    await this.publish(updated);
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
          scope === 'open'
            ? inArray(orders.status, OPEN_ORDER_STATUSES)
            : notInArray(orders.status, OPEN_ORDER_STATUSES),
        ),
      )
      .orderBy(scope === 'open' ? orders.createdAt : desc(orders.createdAt))
      .limit(50);
    return Promise.all(rows.map((o) => this.toDTO(o, 'provider')));
  }

  async getForProvider(providerId: string, id: string) {
    const order = await this.load(id);
    if (order.providerId !== providerId) throw notFound('Order');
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
      }
      return row;
    });
    if (!updated) throw conflict('stale_status', 'This order was updated elsewhere. Refresh and try again.');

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
      .where(and(eq(orders.status, 'placed'), lt(orders.createdAt, cutoff)))
      .returning();
    for (const o of expired) {
      await this.publish(o);
      await this.ctx.push.notifyUsers([o.customerId], {
        title: 'Order cancelled',
        body: `The shop did not confirm ${o.code} in time. Try another shop nearby.`,
        data: { type: 'order', orderId: o.id },
      });
    }
    return expired.length;
  }

  start(intervalMs = 5 * 60_000) {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.expireUnanswered().catch((err) => this.ctx.log.error({ err }, 'order sweep failed'));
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
        createdAt: o.createdAt.toISOString(),
      })),
      total: total?.n ?? 0,
      page: q.page,
      pageSize: q.pageSize,
    };
  }
}
