import type { BillingSummaryDTO, OfferDTO, PriceGuide, ServiceRequestDTO } from '@okoa/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { call, createTestApp, KAMPALA, north, resetDatabase, seedProvider, signIn, type TestApp } from './helpers';

let t: TestApp;

beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());
beforeEach(() => resetDatabase(t.app));

const pickup = { location: KAMPALA, address: 'Jinja Road' };

async function billingOf(token: string) {
  return (await call<BillingSummaryDTO>(t.app, { method: 'GET', url: '/v1/provider/billing', token })).body;
}

async function offers(token: string) {
  return (await call<OfferDTO[]>(t.app, { method: 'GET', url: '/v1/provider/offers', token })).body;
}

async function startWork(token: string, id: string) {
  for (const status of ['en_route', 'arrived', 'in_progress'] as const) {
    const r = await call(t.app, { method: 'POST', url: `/v1/provider/jobs/${id}/status`, token, payload: { status } });
    expect(r.status).toBe(200);
  }
}

function bill(token: string, id: string, repair?: number) {
  return call<ServiceRequestDTO>(t.app, {
    method: 'POST',
    url: `/v1/provider/jobs/${id}/bill`,
    token,
    payload: repair === undefined ? {} : { repair },
  });
}

function finish(token: string, id: string) {
  return call<ServiceRequestDTO>(t.app, {
    method: 'POST',
    url: `/v1/provider/jobs/${id}/status`,
    token,
    payload: { status: 'completed' },
  });
}

/** Works the job through, bills it, takes cash and completes it. */
async function complete(token: string, id: string, amount?: number) {
  await startWork(token, id);
  const billed = await bill(token, id, amount);
  expect(billed.status).toBe(200);
  const cash = await call(t.app, { method: 'POST', url: `/v1/provider/jobs/${id}/cash`, token });
  expect(cash.status).toBe(200);
  return finish(token, id);
}

describe('provider pricing', () => {
  it('quotes a price range from the prices nearby providers have set', async () => {
    await seedProvider(t, { phone: '0700000101', type: 'auto_electrician', ...north(1), rates: { jumpStart: 20_000 } });
    await seedProvider(t, { phone: '0700000102', type: 'mechanic', ...north(2), rates: { jumpStart: 30_000 } });
    await seedProvider(t, { phone: '0700000103', type: 'mechanic', ...north(3), rates: { diagnosis: 25_000 } });
    const driver = await signIn(t, '0772200100');

    const guide = await call<PriceGuide>(t.app, {
      method: 'POST',
      url: '/v1/requests/estimate',
      token: driver.accessToken,
      payload: { service: 'mechanic', issue: 'flat_battery', job: 'jump_start', pickup: KAMPALA },
    });
    expect(guide.status).toBe(200);
    expect(guide.body).toMatchObject({ job: 'jump_start', mode: 'fixed', low: 20_000, high: 30_000, sampleSize: 2 });

    const repair = await call<PriceGuide>(t.app, {
      method: 'POST',
      url: '/v1/requests/estimate',
      token: driver.accessToken,
      payload: { service: 'mechanic', issue: 'overheating', pickup: KAMPALA },
    });
    expect(repair.body).toMatchObject({ job: 'repair', mode: 'estimate', low: 25_000, sampleSize: 1 });

    const wrongJob = await call(t.app, {
      method: 'POST',
      url: '/v1/requests/estimate',
      token: driver.accessToken,
      payload: { service: 'mechanic', issue: 'overheating', job: 'jump_start', pickup: KAMPALA },
    });
    expect(wrongJob.status).toBe(422);
  });

  it('only offers a fixed job to providers who priced it, and locks their price on accept', async () => {
    const unpriced = await seedProvider(t, {
      phone: '0700000111',
      type: 'mechanic',
      ...north(0.5),
      rates: { diagnosis: 30_000 },
    });
    const priced = await seedProvider(t, {
      phone: '0700000112',
      type: 'auto_electrician',
      ...north(2),
      rates: { diagnosis: 30_000, batteryReplacement: 320_000 },
    });
    const driver = await signIn(t, '0772200200');

    const created = await call<ServiceRequestDTO>(t.app, {
      method: 'POST',
      url: '/v1/requests',
      token: driver.accessToken,
      payload: { service: 'mechanic', issue: 'flat_battery', job: 'battery_replacement', pickup },
    });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ job: 'battery_replacement', pricingMode: 'fixed', quote: null });
    expect(created.body.serviceFee).toBeNull();

    expect(await offers(unpriced.session.accessToken)).toHaveLength(0);
    const [offer] = await offers(priced.session.accessToken);
    expect(offer!.quote).toMatchObject({ mode: 'fixed', amount: 320_000 });

    // A later price change does not affect a job already offered at the old price.
    await call(t.app, {
      method: 'PATCH',
      url: '/v1/provider',
      token: priced.session.accessToken,
      payload: { rates: { batteryReplacement: 400_000 } },
    });

    const accepted = await call<ServiceRequestDTO>(t.app, {
      method: 'POST',
      url: `/v1/provider/offers/${offer!.id}/accept`,
      token: priced.session.accessToken,
    });
    expect(accepted.body.quote).toMatchObject({ mode: 'fixed', amount: 320_000 });

    // Fixed jobs are billed at the locked price whatever the provider enters.
    const done = await complete(priced.session.accessToken, created.body.id, 999_000);
    expect(done.status).toBe(200);
    expect(done.body.finalAmount).toBe(320_000);
    expect(done.body.serviceFee).toBe(32_000);

    const customerView = await call<ServiceRequestDTO>(t.app, {
      method: 'GET',
      url: `/v1/requests/${created.body.id}`,
      token: driver.accessToken,
    });
    expect(customerView.body.finalAmount).toBe(320_000);
    expect(customerView.body.serviceFee).toBeNull();

    const billing = await call<BillingSummaryDTO>(t.app, {
      method: 'GET',
      url: '/v1/provider/billing',
      token: priced.session.accessToken,
    });
    expect(billing.body.balance).toBe(32_000);
    expect(billing.body.standing).toBe('due');
    expect(billing.body.charges[0]).toMatchObject({
      kind: 'service_fee',
      amount: 32_000,
      reference: created.body.code,
    });
  });

  it('charges a repair on pairing and bills the price agreed on site', async () => {
    const mech = await seedProvider(t, {
      phone: '0700000121',
      type: 'mechanic',
      ...north(1),
      rates: { diagnosis: 35_000 },
    });
    const driver = await signIn(t, '0772200300');
    const { body: request } = await call<ServiceRequestDTO>(t.app, {
      method: 'POST',
      url: '/v1/requests',
      token: driver.accessToken,
      payload: { service: 'mechanic', issue: 'strange_noise', pickup },
    });
    expect(request).toMatchObject({ job: 'repair', pricingMode: 'estimate' });

    expect(request.customerFee).toMatchObject({ amount: 3_000, payment: null });

    const [offer] = await offers(mech.session.accessToken);
    expect(offer!.quote).toMatchObject({ mode: 'estimate', amount: 35_000 });
    expect(offer!.pairingFee).toBe(5_000);
    const accepted = await call<ServiceRequestDTO>(t.app, {
      method: 'POST',
      url: `/v1/provider/offers/${offer!.id}/accept`,
      token: mech.session.accessToken,
    });
    expect(accepted.body.serviceFee).toBe(5_000);

    // Both sides pay their service fee the moment they are paired.
    const paired = await call<ServiceRequestDTO>(t.app, {
      method: 'GET',
      url: `/v1/requests/${request.id}`,
      token: driver.accessToken,
    });
    expect(paired.body.customerFee).toMatchObject({ amount: 3_000, payment: { status: 'successful', amount: 3_000 } });
    expect((await billingOf(mech.session.accessToken)).charges[0]).toMatchObject({
      kind: 'service_fee',
      amount: 5_000,
      reference: request.code,
    });

    await startWork(mech.session.accessToken, request.id);
    const unbilled = await finish(mech.session.accessToken, request.id);
    expect(unbilled.status).toBe(409);
    expect(unbilled.body).toMatchObject({ error: { code: 'not_billed' } });

    const missing = await bill(mech.session.accessToken, request.id);
    expect(missing.status).toBe(422);
    expect(missing.body).toMatchObject({ error: { code: 'repair_price_required' } });

    // The garage's diagnosis fee plus the repair agreed; it can be corrected until the driver pays.
    await bill(mech.session.accessToken, request.id, 165_000);
    const billed = await bill(mech.session.accessToken, request.id, 150_000);
    expect(billed.body.bill).toMatchObject({
      amount: 185_000,
      lines: [
        { label: 'Diagnosis', amount: 35_000 },
        { label: 'Repair agreed on site', amount: 150_000 },
      ],
      method: null,
      paidAt: null,
    });
    expect(t.push.sent.at(-1)?.message.title).toBe('Your bill is ready');

    const unpaid = await finish(mech.session.accessToken, request.id);
    expect(unpaid.body).toMatchObject({ error: { code: 'not_paid' } });

    const paid = await call<ServiceRequestDTO>(t.app, {
      method: 'POST',
      url: `/v1/requests/${request.id}/pay`,
      token: driver.accessToken,
      payload: { method: 'mobile_money' },
    });
    expect(paid.status).toBe(200);
    expect(paid.body.bill).toMatchObject({ amount: 185_000, method: 'mobile_money' });
    expect(paid.body.bill?.paidAt).not.toBeNull();
    expect(paid.body.bill?.payment).toMatchObject({ status: 'successful', phone: '+256772200300' });

    const rebill = await bill(mech.session.accessToken, request.id, 1_000);
    expect(rebill.body).toMatchObject({ error: { code: 'already_paid' } });

    const done = await finish(mech.session.accessToken, request.id);
    expect(done.status).toBe(200);
    expect(done.body.finalAmount).toBe(185_000);
    // No percentage on top of the pairing fee.
    expect(done.body.serviceFee).toBe(5_000);

    // Okoa holds the money paid in the app and owes it to the mechanic, less the fee.
    const billing = await billingOf(mech.session.accessToken);
    expect(billing.balance).toBe(5_000 - 185_000);
    expect(billing.charges[0]).toMatchObject({ kind: 'collection', amount: -185_000 });
  });

  it('refunds the driver’s service fee when nobody is paired', async () => {
    await seedProvider(t, { phone: '0700000141', type: 'mechanic', ...north(1), rates: { diagnosis: 35_000 } });
    const driver = await signIn(t, '0772200500');
    const { body: request } = await call<ServiceRequestDTO>(t.app, {
      method: 'POST',
      url: '/v1/requests',
      token: driver.accessToken,
      payload: { service: 'mechanic', issue: 'overheating', pickup },
    });
    // Nothing is taken while searching, so cancelling now costs nothing.
    const cancelled = await call<ServiceRequestDTO>(t.app, {
      method: 'POST',
      url: `/v1/requests/${request.id}/cancel`,
      token: driver.accessToken,
      payload: {},
    });
    expect(cancelled.body.customerFee?.payment).toBeNull();
  });

  it('lets the driver retry a declined service fee from another number', async () => {
    const mech = await seedProvider(t, {
      phone: '0700000151',
      type: 'mechanic',
      ...north(1),
      rates: { diagnosis: 35_000 },
    });
    // The sandbox declines numbers ending in 000000.
    const driver = await signIn(t, '0772000000');
    const { body: request } = await call<ServiceRequestDTO>(t.app, {
      method: 'POST',
      url: '/v1/requests',
      token: driver.accessToken,
      payload: { service: 'mechanic', issue: 'overheating', pickup },
    });
    const [offer] = await offers(mech.session.accessToken);
    await call(t.app, {
      method: 'POST',
      url: `/v1/provider/offers/${offer!.id}/accept`,
      token: mech.session.accessToken,
    });

    const declined = await call<ServiceRequestDTO>(t.app, {
      method: 'GET',
      url: `/v1/requests/${request.id}`,
      token: driver.accessToken,
    });
    expect(declined.body.customerFee?.payment).toMatchObject({ status: 'failed' });
    expect(declined.body.customerFee?.payment?.failureReason).toBeTruthy();

    const retried = await call<ServiceRequestDTO>(t.app, {
      method: 'POST',
      url: `/v1/requests/${request.id}/service-fee`,
      token: driver.accessToken,
      payload: { phone: '0772200600' },
    });
    expect(retried.status).toBe(200);
    expect(retried.body.customerFee?.payment).toMatchObject({ status: 'successful', phone: '+256772200600' });

    // A paired job the driver cancels keeps the fee: the mechanic already set out.
    await call(t.app, {
      method: 'POST',
      url: `/v1/requests/${request.id}/cancel`,
      token: driver.accessToken,
      payload: {},
    });
    const after = await call<ServiceRequestDTO>(t.app, {
      method: 'GET',
      url: `/v1/requests/${request.id}`,
      token: driver.accessToken,
    });
    expect(after.body.customerFee?.payment?.status).toBe('successful');
  });

  it('charges fuel at the station’s pump price and takes its fee on delivery only', async () => {
    const station = await seedProvider(t, {
      phone: '0700000131',
      type: 'fuel_station',
      ...north(1),
      rates: { fuelDelivery: 12_000 },
      fuelPrices: { petrol: 5_000 },
    });
    // Sells no diesel, so it is never offered diesel deliveries.
    const driver = await signIn(t, '0772200400');
    const diesel = await call<ServiceRequestDTO>(t.app, {
      method: 'POST',
      url: '/v1/requests',
      token: driver.accessToken,
      payload: { service: 'fuel', fuel: { fuelType: 'diesel', litres: 10 }, pickup },
    });
    expect(await offers(station.session.accessToken)).toHaveLength(0);
    const cancelled = await call(t.app, {
      method: 'POST',
      url: `/v1/requests/${diesel.body.id}/cancel`,
      token: driver.accessToken,
      payload: {},
    });
    expect(cancelled.status).toBe(200);

    const { body: request } = await call<ServiceRequestDTO>(t.app, {
      method: 'POST',
      url: '/v1/requests',
      token: driver.accessToken,
      payload: { service: 'fuel', fuel: { fuelType: 'petrol', litres: 10 }, pickup },
    });
    const [offer] = await offers(station.session.accessToken);
    expect(offer!.quote.amount).toBe(50_000 + 12_000);
    await call(t.app, {
      method: 'POST',
      url: `/v1/provider/offers/${offer!.id}/accept`,
      token: station.session.accessToken,
    });
    const done = await complete(station.session.accessToken, request.id);
    expect(done.body.finalAmount).toBe(62_000);
    expect(done.body.serviceFee).toBe(1_200);
  });
});
