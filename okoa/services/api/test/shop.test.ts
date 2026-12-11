import type { CatalogItemDTO, OrderDTO, ShopItemDTO } from '@okoa/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { call, createTestApp, KAMPALA, north, resetDatabase, seedProvider, signIn, type TestApp } from './helpers';

let t: TestApp;

beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());
beforeEach(() => resetDatabase(t.app));

const brakePads = {
  kind: 'part',
  category: 'brakes',
  name: 'Brake pads (front)',
  brand: 'Bosch',
  condition: 'new',
  price: 85_000,
  stock: 3,
  vehicleFit: 'Toyota Premio 2007–2016',
  durationMinutes: 60,
};

async function addItem(token: string, item: Record<string, unknown>) {
  const res = await call<CatalogItemDTO>(t.app, { method: 'POST', url: '/v1/provider/catalog', token, payload: item });
  expect(res.status).toBe(201);
  return res.body;
}

async function search(token: string, query: string) {
  return call<ShopItemDTO[]>(t.app, {
    method: 'GET',
    url: `/v1/shop/items?lat=${KAMPALA.lat}&lng=${KAMPALA.lng}&${query}`,
    token,
  });
}

describe('shop catalog', () => {
  it('lets a shop list parts and services and drivers find them nearby', async () => {
    const parts = await seedProvider(t, { phone: '0700000201', type: 'spare_parts', ...north(2) });
    const garage = await seedProvider(t, { phone: '0700000202', type: 'mechanic', ...north(1) });
    const distant = await seedProvider(t, { phone: '0700000203', type: 'spare_parts', ...north(80) });

    const pads = await addItem(parts.session.accessToken, brakePads);
    // Fields that do not apply to a part are dropped.
    expect(pads).toMatchObject({ condition: 'new', durationMinutes: null, inStock: true, currency: 'UGX' });
    await addItem(garage.session.accessToken, {
      kind: 'service',
      category: 'servicing',
      name: 'Minor service (oil and filters)',
      price: 180_000,
      durationMinutes: 90,
      condition: 'used',
    });
    await addItem(distant.session.accessToken, { ...brakePads, price: 60_000 });

    const driver = await signIn(t, '0772300100');
    const near = await search(driver.accessToken, 'kind=part&q=premio brake');
    expect(near.status).toBe(200);
    expect(near.body.map((i) => i.name)).toEqual(['Brake pads (front)']);
    expect(near.body[0]!.provider).toMatchObject({ businessName: parts.provider.businessName, deliveryFee: 10_000 });
    expect(near.body[0]!.provider.distanceM).toBeGreaterThan(1_500);

    // Distance needs a position: without one the item page has none to show.
    const bare = await call<ShopItemDTO>(t.app, {
      method: 'GET',
      url: `/v1/shop/items/${pads.id}`,
      token: driver.accessToken,
    });
    expect(bare.status).toBe(200);
    expect(bare.body.provider.distanceM).toBeNull();
    const located = await call<ShopItemDTO>(t.app, {
      method: 'GET',
      url: `/v1/shop/items/${pads.id}?lat=${KAMPALA.lat}&lng=${KAMPALA.lng}`,
      token: driver.accessToken,
    });
    expect(located.body.provider.distanceM).toBeGreaterThan(1_500);
    expect(located.body.provider.distanceM).toBeLessThan(2_500);

    const services = await search(driver.accessToken, 'kind=service');
    expect(services.body).toHaveLength(1);
    expect(services.body[0]).toMatchObject({ condition: null, durationMinutes: 90 });

    const mismatched = await call(t.app, {
      method: 'POST',
      url: '/v1/provider/catalog',
      token: parts.session.accessToken,
      payload: { ...brakePads, category: 'car_wash' },
    });
    expect(mismatched.status).toBe(422);

    // Hidden items and archived items drop out of the shop.
    await call(t.app, {
      method: 'PATCH',
      url: `/v1/provider/catalog/${pads.id}`,
      token: parts.session.accessToken,
      payload: { isActive: false },
    });
    expect((await search(driver.accessToken, 'kind=part')).body).toHaveLength(0);
    const removed = await call(t.app, {
      method: 'DELETE',
      url: `/v1/provider/catalog/${pads.id}`,
      token: parts.session.accessToken,
    });
    expect(removed.status).toBe(204);
    const own = await call<CatalogItemDTO[]>(t.app, {
      method: 'GET',
      url: '/v1/provider/catalog',
      token: parts.session.accessToken,
    });
    expect(own.body).toHaveLength(0);
  });
});

describe('shop orders', () => {
  it('takes a delivery order from placement to completion and bills the shop', async () => {
    const shop = await seedProvider(t, { phone: '0700000301', type: 'spare_parts', ...north(2) });
    const item = await addItem(shop.session.accessToken, brakePads);
    const driver = await signIn(t, '0772300200');

    const tooMany = await call(t.app, {
      method: 'POST',
      url: '/v1/orders',
      token: driver.accessToken,
      payload: { lines: [{ itemId: item.id, quantity: 4 }], fulfilment: 'pickup' },
    });
    expect(tooMany.status).toBe(409);
    expect(tooMany.body.error.code).toBe('out_of_stock');

    const placed = await call<OrderDTO>(t.app, {
      method: 'POST',
      url: '/v1/orders',
      token: driver.accessToken,
      payload: {
        lines: [{ itemId: item.id, quantity: 2 }],
        fulfilment: 'delivery',
        delivery: { location: KAMPALA, address: 'Kampala Road' },
        notes: 'Call when outside',
      },
    });
    expect(placed.status).toBe(201);
    expect(placed.body).toMatchObject({
      status: 'placed',
      subtotal: 170_000,
      deliveryFee: 10_000,
      total: 180_000,
      serviceFee: null,
    });
    expect(placed.body.code).toMatch(/^OR-[A-Z0-9]{6}$/);
    expect(t.realtime.eventsFor(`provider:${shop.provider.id}`, 'order:updated')).toHaveLength(1);

    const open = await call<OrderDTO[]>(t.app, {
      method: 'GET',
      url: '/v1/provider/orders',
      token: shop.session.accessToken,
    });
    expect(open.body).toHaveLength(1);
    expect(open.body[0]!.customer?.phone).toBe('+256772300200');

    const move = (status: string, extra: Record<string, unknown> = {}) =>
      call<OrderDTO>(t.app, {
        method: 'POST',
        url: `/v1/provider/orders/${placed.body.id}/status`,
        token: shop.session.accessToken,
        payload: { status, ...extra },
      });

    expect((await move('ready')).status).toBe(409);
    expect((await move('accepted')).body.status).toBe('accepted');
    // Delivery orders go out for delivery rather than waiting for collection.
    expect((await move('ready')).status).toBe(409);
    expect((await move('out_for_delivery')).body.status).toBe('out_for_delivery');

    const cancel = await call(t.app, {
      method: 'POST',
      url: `/v1/orders/${placed.body.id}/cancel`,
      token: driver.accessToken,
      payload: {},
    });
    expect(cancel.status).toBe(409);

    const done = await move('completed');
    expect(done.body).toMatchObject({ status: 'completed', serviceFee: 8_500 });

    const items = await call<CatalogItemDTO[]>(t.app, {
      method: 'GET',
      url: '/v1/provider/catalog',
      token: shop.session.accessToken,
    });
    expect(items.body[0]!.stock).toBe(1);

    const history = await call<OrderDTO[]>(t.app, { method: 'GET', url: '/v1/orders', token: driver.accessToken });
    expect(history.body.map((o) => o.status)).toEqual(['completed']);
  });

  it('refuses delivery from shops that only offer collection and lets shops decline with a reason', async () => {
    const shop = await seedProvider(t, { phone: '0700000311', type: 'spare_parts', ...north(1), rates: {} });
    const item = await addItem(shop.session.accessToken, { ...brakePads, stock: null });
    const driver = await signIn(t, '0772300300');

    const delivery = await call(t.app, {
      method: 'POST',
      url: '/v1/orders',
      token: driver.accessToken,
      payload: {
        lines: [{ itemId: item.id, quantity: 1 }],
        fulfilment: 'delivery',
        delivery: { location: KAMPALA, address: null },
      },
    });
    expect(delivery.body.error?.code).toBe('no_delivery');

    const { body: order } = await call<OrderDTO>(t.app, {
      method: 'POST',
      url: '/v1/orders',
      token: driver.accessToken,
      payload: { lines: [{ itemId: item.id, quantity: 1 }], fulfilment: 'pickup' },
    });
    const noReason = await call(t.app, {
      method: 'POST',
      url: `/v1/provider/orders/${order.id}/status`,
      token: shop.session.accessToken,
      payload: { status: 'declined' },
    });
    expect(noReason.status).toBe(422);
    const declined = await call<OrderDTO>(t.app, {
      method: 'POST',
      url: `/v1/provider/orders/${order.id}/status`,
      token: shop.session.accessToken,
      payload: { status: 'declined', reason: 'Sold out this morning' },
    });
    expect(declined.body).toMatchObject({ status: 'declined', reason: 'Sold out this morning', serviceFee: null });
  });

  it('cancels orders a shop never answers', async () => {
    const shop = await seedProvider(t, { phone: '0700000321', type: 'spare_parts', ...north(1) });
    const item = await addItem(shop.session.accessToken, brakePads);
    const driver = await signIn(t, '0772300400');
    const { body: order } = await call<OrderDTO>(t.app, {
      method: 'POST',
      url: '/v1/orders',
      token: driver.accessToken,
      payload: { lines: [{ itemId: item.id, quantity: 1 }], fulfilment: 'pickup' },
    });

    expect(await t.app.services.orders.expireUnanswered(new Date(Date.now() + 25 * 60 * 60 * 1000))).toBe(1);
    const after = await call<OrderDTO>(t.app, {
      method: 'GET',
      url: `/v1/orders/${order.id}`,
      token: driver.accessToken,
    });
    expect(after.body).toMatchObject({ status: 'cancelled', reason: 'The shop did not respond in time' });
  });
});
