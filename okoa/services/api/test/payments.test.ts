import type {
  AdminBillingOverviewDTO,
  AdminMobilePaymentRowDTO,
  AdminOrderRowDTO,
  BillingSummaryDTO,
  CatalogItemDTO,
  MobilePaymentDTO,
  OrderDTO,
  Paginated,
} from '@okoa/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MtnMomoGateway } from '../src/modules/payments/gateway';
import {
  call,
  createStaff,
  createTestApp,
  north,
  resetDatabase,
  ScriptedGateway,
  seedProvider,
  signIn,
  type TestApp,
} from './helpers';

const battery = {
  kind: 'part',
  category: 'electrical',
  name: 'Battery 70Ah',
  brand: 'Chloride Exide',
  condition: 'new',
  price: 380_000,
  fittingPrice: 20_000,
  stock: 5,
};

async function addItem(t: TestApp, token: string, item: Record<string, unknown>) {
  const res = await call<CatalogItemDTO>(t.app, { method: 'POST', url: '/v1/provider/catalog', token, payload: item });
  expect(res.status).toBe(201);
  return res.body;
}

function order(t: TestApp, token: string, payload: Record<string, unknown>) {
  return call<OrderDTO>(t.app, { method: 'POST', url: '/v1/orders', token, payload });
}

function moveOrder(t: TestApp, token: string, id: string, status: string, reason?: string) {
  return call<OrderDTO>(t.app, {
    method: 'POST',
    url: `/v1/provider/orders/${id}/status`,
    token,
    payload: reason ? { status, reason } : { status },
  });
}

async function shopOrders(t: TestApp, token: string) {
  return (await call<OrderDTO[]>(t.app, { method: 'GET', url: '/v1/provider/orders?scope=open', token })).body;
}

describe('paying for shop orders in the app (sandbox)', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.close());
  beforeEach(() => resetDatabase(t.app));

  it('sends a paid order to the shop, with fitting, and credits the shop on completion', async () => {
    const shop = await seedProvider(t, { phone: '0700000701', type: 'spare_parts', ...north(1) });
    const item = await addItem(t, shop.session.accessToken, battery);
    expect(item.fittingPrice).toBe(20_000);
    // Services are carried out by the business anyway, so they have no fitting price.
    const service = await addItem(t, shop.session.accessToken, {
      kind: 'service',
      category: 'servicing',
      name: 'Battery health check',
      price: 10_000,
      fittingPrice: 5_000,
    });
    expect(service.fittingPrice).toBeNull();

    const driver = await signIn(t, '0772700100');
    const noFitting = await order(t, driver.accessToken, {
      lines: [{ itemId: service.id, quantity: 1, fitting: true }],
      fulfilment: 'pickup',
    });
    expect(noFitting.status).toBe(422);

    const placed = await order(t, driver.accessToken, {
      lines: [{ itemId: item.id, quantity: 1, fitting: true }],
      fulfilment: 'pickup',
      payment: 'mobile_money',
    });
    expect(placed.status).toBe(201);
    expect(placed.body).toMatchObject({ status: 'placed', paymentMethod: 'mobile_money', total: 400_000 });
    expect(placed.body.lines[0]).toMatchObject({ unitPrice: 380_000, fitting: 20_000, total: 400_000 });
    expect(placed.body.paidAt).not.toBeNull();
    expect(placed.body.payment).toMatchObject({ status: 'successful', amount: 400_000, phone: '+256772700100' });
    expect(t.push.sent.at(-1)?.message).toMatchObject({ title: 'New order', body: expect.stringContaining('paid') });

    const [seen] = await shopOrders(t, shop.session.accessToken);
    expect(seen).toMatchObject({ id: placed.body.id, paymentMethod: 'mobile_money', payment: null });

    for (const status of ['accepted', 'ready', 'completed']) {
      expect((await moveOrder(t, shop.session.accessToken, placed.body.id, status)).status).toBe(200);
    }
    const billing = (
      await call<BillingSummaryDTO>(t.app, {
        method: 'GET',
        url: '/v1/provider/billing',
        token: shop.session.accessToken,
      })
    ).body;
    // 5% of the goods and fitting, against the 400,000 Okoa collected for the shop.
    expect(billing.charges.map((c) => [c.kind, c.amount])).toEqual(
      expect.arrayContaining([
        ['service_fee', 20_000],
        ['collection', -400_000],
      ]),
    );
    expect(billing.balance).toBe(20_000 - 400_000);

    const staff = await createStaff(t);
    const listed = await call<Paginated<AdminOrderRowDTO>>(t.app, {
      method: 'GET',
      url: '/v1/admin/orders',
      token: staff,
    });
    expect(listed.body.items[0]).toMatchObject({ paymentMethod: 'mobile_money', paidAt: expect.any(String) });
  });

  it('keeps an unpaid order from the shop until it is paid, and drops it if it never is', async () => {
    const shop = await seedProvider(t, { phone: '0700000711', type: 'spare_parts', ...north(1) });
    const item = await addItem(t, shop.session.accessToken, battery);
    // The sandbox declines numbers ending in 000000.
    const driver = await signIn(t, '0772000000');

    const { body: declined } = await order(t, driver.accessToken, {
      lines: [{ itemId: item.id, quantity: 1 }],
      fulfilment: 'pickup',
      payment: 'mobile_money',
    });
    expect(declined).toMatchObject({ status: 'awaiting_payment', paidAt: null, payment: { status: 'failed' } });
    expect(await shopOrders(t, shop.session.accessToken)).toHaveLength(0);
    const hidden = await call(t.app, {
      method: 'GET',
      url: `/v1/provider/orders/${declined.id}`,
      token: shop.session.accessToken,
    });
    expect(hidden.status).toBe(404);

    const retried = await call<OrderDTO>(t.app, {
      method: 'POST',
      url: `/v1/orders/${declined.id}/pay`,
      token: driver.accessToken,
      payload: { phone: '0772700200' },
    });
    expect(retried.body).toMatchObject({ status: 'placed', payment: { status: 'successful', phone: '+256772700200' } });
    expect(await shopOrders(t, shop.session.accessToken)).toHaveLength(1);

    const { body: abandoned } = await order(t, driver.accessToken, {
      lines: [{ itemId: item.id, quantity: 1 }],
      fulfilment: 'pickup',
      payment: 'mobile_money',
    });
    expect(abandoned.status).toBe('awaiting_payment');
    await t.app.services.orders.sweep(new Date(Date.now() + 31 * 60_000));
    const after = await call<OrderDTO>(t.app, {
      method: 'GET',
      url: `/v1/orders/${abandoned.id}`,
      token: driver.accessToken,
    });
    expect(after.body).toMatchObject({ status: 'cancelled', reason: 'The payment was not completed' });
    // The shop never hears of it.
    const history = await call<OrderDTO[]>(t.app, {
      method: 'GET',
      url: '/v1/provider/orders?scope=history',
      token: shop.session.accessToken,
    });
    expect(history.body).toHaveLength(0);
  });

  it('refuses in-app payment when it is switched off', async () => {
    const manual = await createTestApp({ PAYMENTS_DRIVER: 'manual', PAYMENTS_MERCHANT_CODE: '123456' });
    try {
      await resetDatabase(manual.app);
      const shop = await seedProvider(manual, { phone: '0700000721', type: 'spare_parts', ...north(1) });
      const item = await addItem(manual, shop.session.accessToken, battery);
      const driver = await signIn(manual, '0772700300');
      const res = await order(manual, driver.accessToken, {
        lines: [{ itemId: item.id, quantity: 1 }],
        fulfilment: 'pickup',
        payment: 'mobile_money',
      });
      expect(res.status).toBe(409);
      const cash = await order(manual, driver.accessToken, {
        lines: [{ itemId: item.id, quantity: 1 }],
        fulfilment: 'pickup',
      });
      expect(cash.body).toMatchObject({ status: 'placed', paymentMethod: 'cash', payment: null });
    } finally {
      await manual.close();
    }
  });
});

describe('payments that take time to approve', () => {
  let t: TestApp;
  const gateway = new ScriptedGateway();
  beforeAll(async () => {
    t = await createTestApp({}, { paymentGateway: gateway });
  });
  afterAll(() => t.close());
  beforeEach(() => resetDatabase(t.app));

  it('refunds a paid order the shop declines, once finance has sent the money back', async () => {
    const staff = await createStaff(t);
    const shop = await seedProvider(t, { phone: '0700000731', type: 'spare_parts', ...north(1) });
    const item = await addItem(t, shop.session.accessToken, battery);
    const driver = await signIn(t, '0772700400');

    const { body: waiting } = await order(t, driver.accessToken, {
      lines: [{ itemId: item.id, quantity: 2 }],
      fulfilment: 'pickup',
      payment: 'mobile_money',
    });
    expect(waiting).toMatchObject({ status: 'awaiting_payment', payment: { status: 'pending', amount: 760_000 } });
    expect(gateway.requests.at(-1)).toMatchObject({ amount: 760_000, phone: '+256772700400' });

    // A second attempt while the first is waiting is refused.
    const twice = await call(t.app, { method: 'POST', url: `/v1/orders/${waiting.id}/pay`, token: driver.accessToken });
    expect(twice.status).toBe(409);

    gateway.settleAll({ status: 'successful' });
    const payment = await call<MobilePaymentDTO>(t.app, {
      method: 'GET',
      url: `/v1/payments/${waiting.payment!.id}`,
      token: driver.accessToken,
    });
    expect(payment.body.status).toBe('successful');
    // Nobody else can look at the payment.
    const other = await signIn(t, '0772700500');
    expect(
      (await call(t.app, { method: 'GET', url: `/v1/payments/${waiting.payment!.id}`, token: other.accessToken }))
        .status,
    ).toBe(404);

    const [seen] = await shopOrders(t, shop.session.accessToken);
    expect(seen!.status).toBe('placed');
    const declined = await moveOrder(t, shop.session.accessToken, waiting.id, 'declined', 'Out of that size');
    expect(declined.body.status).toBe('declined');
    expect(t.push.sent.at(-1)?.message.body).toContain('Your payment will be refunded.');

    const due = await call<Paginated<AdminMobilePaymentRowDTO>>(t.app, {
      method: 'GET',
      url: '/v1/admin/mobile-payments?status=refund_due',
      token: staff,
    });
    expect(due.body.items).toHaveLength(1);
    expect(due.body.items[0]).toMatchObject({ amount: 760_000, subjectCode: waiting.code, payerName: 'Test Driver' });
    // Finance sees the whole number only while the money has to be sent back.
    expect(due.body.items[0]!.phone).toBe('+256772700400');
    expect(
      (await call<AdminBillingOverviewDTO>(t.app, { method: 'GET', url: '/v1/admin/billing/overview', token: staff }))
        .body.refundsDue,
    ).toBe(1);

    const refunded = await call<MobilePaymentDTO>(t.app, {
      method: 'POST',
      url: `/v1/admin/mobile-payments/${due.body.items[0]!.id}/refunded`,
      token: staff,
      payload: { reference: 'MP240611.1234.A56789' },
    });
    expect(refunded.body.status).toBe('refunded');
    const again = await call(t.app, {
      method: 'POST',
      url: `/v1/admin/mobile-payments/${due.body.items[0]!.id}/refunded`,
      token: staff,
      payload: { reference: 'MP240611.1234.A56789' },
    });
    expect(again.status).toBe(409);
    const listed = await call<Paginated<AdminMobilePaymentRowDTO>>(t.app, {
      method: 'GET',
      url: '/v1/admin/mobile-payments?purpose=order',
      token: staff,
    });
    expect(listed.body.items[0]).toMatchObject({ status: 'refunded' });
    expect(listed.body.items[0]!.phone).not.toContain('772700400');
  });

  it('refunds a payment approved after the order was cancelled', async () => {
    const shop = await seedProvider(t, { phone: '0700000741', type: 'spare_parts', ...north(1) });
    const item = await addItem(t, shop.session.accessToken, battery);
    const driver = await signIn(t, '0772700600');
    const { body: waiting } = await order(t, driver.accessToken, {
      lines: [{ itemId: item.id, quantity: 1 }],
      fulfilment: 'pickup',
      payment: 'mobile_money',
    });
    const cancelled = await call<OrderDTO>(t.app, {
      method: 'POST',
      url: `/v1/orders/${waiting.id}/cancel`,
      token: driver.accessToken,
      payload: {},
    });
    expect(cancelled.body.status).toBe('cancelled');

    gateway.settleAll({ status: 'successful' });
    await t.app.services.payments.sweep();
    const after = await call<OrderDTO>(t.app, {
      method: 'GET',
      url: `/v1/orders/${waiting.id}`,
      token: driver.accessToken,
    });
    expect(after.body).toMatchObject({ status: 'cancelled', payment: { status: 'refund_due' } });
    expect(await shopOrders(t, shop.session.accessToken)).toHaveLength(0);
  });

  it('pays partners what was collected for them, and no more', async () => {
    const staff = await createStaff(t);
    const shop = await seedProvider(t, {
      phone: '0700000751',
      type: 'spare_parts',
      ...north(1),
      name: 'Ntinda Auto Spares',
    });
    const item = await addItem(t, shop.session.accessToken, { ...battery, fittingPrice: null });
    const driver = await signIn(t, '0772700700');
    const { body: waiting } = await order(t, driver.accessToken, {
      lines: [{ itemId: item.id, quantity: 1 }],
      fulfilment: 'pickup',
      payment: 'mobile_money',
    });
    gateway.settleAll({ status: 'successful' });
    await t.app.services.payments.sweep();
    for (const status of ['accepted', 'ready', 'completed']) {
      await moveOrder(t, shop.session.accessToken, waiting.id, status);
    }

    const overview = (
      await call<AdminBillingOverviewDTO>(t.app, { method: 'GET', url: '/v1/admin/billing/overview', token: staff })
    ).body;
    // 380,000 collected less the 5% fee.
    expect(overview.owedToPartners).toBe(361_000);
    expect(overview.payoutsDue).toEqual([
      {
        providerId: shop.provider.id,
        businessName: 'Ntinda Auto Spares',
        amount: 361_000,
        payoutPhone: shop.provider.contactPhone,
      },
    ]);

    const tooMuch = await call(t.app, {
      method: 'POST',
      url: `/v1/admin/billing/providers/${shop.provider.id}/payouts`,
      token: staff,
      payload: { amount: 400_000, method: 'mobile_money', reference: 'MP240611.2000.B11111' },
    });
    expect(tooMuch.status).toBe(422);

    const paidOut = await call<BillingSummaryDTO>(t.app, {
      method: 'POST',
      url: `/v1/admin/billing/providers/${shop.provider.id}/payouts`,
      token: staff,
      payload: { amount: 361_000, method: 'mobile_money', reference: 'MP240611.2000.B11111' },
    });
    expect(paidOut.status).toBe(200);
    expect(paidOut.body.balance).toBe(0);
    expect(paidOut.body.charges[0]).toMatchObject({ kind: 'payout', amount: 361_000 });
  });
});

describe('MTN MoMo gateway', () => {
  const config = {
    baseUrl: 'https://momo.test',
    targetEnvironment: 'sandbox',
    subscriptionKey: 'sub-key',
    apiUser: 'api-user',
    apiKey: 'api-key',
    currency: 'EUR',
    callbackUrl: 'https://api.example.com/v1/payments/callbacks/mtn',
  };
  const log = { warn: vi.fn(), error: vi.fn(), info: vi.fn() } as never;

  function respond(status: number, body?: unknown) {
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }

  it('requests a payment and reads its outcome', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(respond(200, { access_token: 'tok', token_type: 'access_token', expires_in: 3600 }))
      .mockResolvedValueOnce(respond(202))
      .mockResolvedValueOnce(respond(200, { status: 'PENDING' }))
      .mockResolvedValueOnce(respond(200, { status: 'FAILED', reason: 'NOT_ENOUGH_FUNDS' }));
    const gateway = new MtnMomoGateway(config, log, fetchMock);

    const { externalRef, outcome } = await gateway.requestToPay({
      reference: 'OKP-TEST1',
      amount: 3_000,
      currency: 'UGX',
      phone: '+256772000111',
      description: 'Okoa service fee',
    });
    expect(outcome).toEqual({ status: 'pending' });

    const [tokenUrl, tokenInit] = fetchMock.mock.calls[0]!;
    expect(tokenUrl).toBe('https://momo.test/collection/token/');
    expect(tokenInit.headers.Authorization).toBe(`Basic ${Buffer.from('api-user:api-key').toString('base64')}`);

    const [payUrl, payInit] = fetchMock.mock.calls[1]!;
    expect(payUrl).toBe('https://momo.test/collection/v1_0/requesttopay');
    expect(payInit.headers).toMatchObject({
      Authorization: 'Bearer tok',
      'X-Reference-Id': externalRef,
      'X-Target-Environment': 'sandbox',
      'X-Callback-Url': config.callbackUrl,
      'Ocp-Apim-Subscription-Key': 'sub-key',
    });
    expect(JSON.parse(payInit.body)).toEqual({
      amount: '3000',
      currency: 'EUR',
      externalId: 'OKP-TEST1',
      payer: { partyIdType: 'MSISDN', partyId: '256772000111' },
      payerMessage: 'Okoa service fee',
      payeeNote: 'OKP-TEST1',
    });

    const pending = { externalRef, phone: '+256772000111', createdAt: new Date() };
    expect(await gateway.check(pending)).toEqual({ status: 'pending' });
    expect(await gateway.check(pending)).toEqual({
      status: 'failed',
      reason: 'There is not enough money on your mobile money account.',
    });
    // The token is reused until it expires.
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock.mock.calls[3]![0]).toBe(`https://momo.test/collection/v1_0/requesttopay/${externalRef}`);
  });

  it('treats an unreachable or failing service as unavailable rather than declined', async () => {
    const down = new MtnMomoGateway(config, log, vi.fn().mockRejectedValue(new TypeError('fetch failed')));
    await expect(
      down.requestToPay({
        reference: 'OKP-TEST2',
        amount: 1_000,
        currency: 'UGX',
        phone: '+256772000222',
        description: 'x',
      }),
    ).rejects.toThrow('MTN MoMo did not respond');

    const broken = new MtnMomoGateway(
      config,
      log,
      vi
        .fn()
        .mockResolvedValueOnce(respond(200, { access_token: 'tok', expires_in: 3600 }))
        .mockResolvedValueOnce(respond(500)),
    );
    await expect(
      broken.requestToPay({
        reference: 'OKP-TEST3',
        amount: 1_000,
        currency: 'UGX',
        phone: '+256772000333',
        description: 'x',
      }),
    ).rejects.toThrow('MTN MoMo answered 500');
  });
});
