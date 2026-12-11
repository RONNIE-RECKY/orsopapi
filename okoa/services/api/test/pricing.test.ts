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

async function offers(token: string) {
  return (await call<OfferDTO[]>(t.app, { method: 'GET', url: '/v1/provider/offers', token })).body;
}

async function complete(token: string, id: string, finalAmount?: number) {
  for (const status of ['en_route', 'arrived', 'in_progress'] as const) {
    const r = await call(t.app, { method: 'POST', url: `/v1/provider/jobs/${id}/status`, token, payload: { status } });
    expect(r.status).toBe(200);
  }
  return call<ServiceRequestDTO>(t.app, {
    method: 'POST',
    url: `/v1/provider/jobs/${id}/status`,
    token,
    payload: finalAmount === undefined ? { status: 'completed' } : { status: 'completed', finalAmount },
  });
}

describe('provider pricing', () => {
  it('quotes a price range from the prices nearby providers have set', async () => {
    await seedProvider(t, { phone: '0700000101', type: 'auto_electrician', ...north(1), rates: { jumpStart: 20_000 } });
    await seedProvider(t, { phone: '0700000102', type: 'mechanic', ...north(2), rates: { jumpStart: 30_000 } });
    await seedProvider(t, { phone: '0700000103', type: 'mechanic', ...north(3), rates: { callout: 25_000 } });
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
      rates: { callout: 30_000 },
    });
    const priced = await seedProvider(t, {
      phone: '0700000112',
      type: 'auto_electrician',
      ...north(2),
      rates: { callout: 30_000, batteryReplacement: 320_000 },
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

    // Fixed jobs are charged at the locked price whatever is entered at completion.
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

  it('leaves a repair as an estimate until the provider enters the agreed total', async () => {
    const mech = await seedProvider(t, {
      phone: '0700000121',
      type: 'mechanic',
      ...north(1),
      rates: { callout: 35_000 },
    });
    const driver = await signIn(t, '0772200300');
    const { body: request } = await call<ServiceRequestDTO>(t.app, {
      method: 'POST',
      url: '/v1/requests',
      token: driver.accessToken,
      payload: { service: 'mechanic', issue: 'strange_noise', pickup },
    });
    expect(request).toMatchObject({ job: 'repair', pricingMode: 'estimate' });

    const [offer] = await offers(mech.session.accessToken);
    expect(offer!.quote).toMatchObject({ mode: 'estimate', amount: 35_000 });
    await call(t.app, {
      method: 'POST',
      url: `/v1/provider/offers/${offer!.id}/accept`,
      token: mech.session.accessToken,
    });

    const missing = await complete(mech.session.accessToken, request.id);
    expect(missing.status).toBe(422);
    expect(missing.body).toMatchObject({ error: { code: 'amount_required' } });

    const done = await call<ServiceRequestDTO>(t.app, {
      method: 'POST',
      url: `/v1/provider/jobs/${request.id}/status`,
      token: mech.session.accessToken,
      payload: { status: 'completed', finalAmount: 185_000 },
    });
    expect(done.status).toBe(200);
    expect(done.body.finalAmount).toBe(185_000);
    expect(done.body.serviceFee).toBe(18_500);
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
