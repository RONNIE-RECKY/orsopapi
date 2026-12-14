import type { OfferDTO, ServiceRequestDTO } from '@okoa/shared';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { providers, requestOffers } from '../src/db/schema';
import { call, createTestApp, KAMPALA, north, resetDatabase, seedProvider, signIn, type TestApp } from './helpers';

let t: TestApp;

beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());
beforeEach(() => resetDatabase(t.app));

const breakdown = {
  service: 'mechanic',
  issue: 'overheating',
  pickup: { location: KAMPALA, address: 'Kampala Road, opposite the post office' },
  vehicle: { make: 'Toyota', model: 'Premio', plate: 'UBA 123X', vehicleClass: 'car' },
  notes: 'Steam from the bonnet',
};

async function offersFor(token: string) {
  return (await call<OfferDTO[]>(t.app, { method: 'GET', url: '/v1/provider/offers', token })).body;
}

describe('dispatch', () => {
  it('offers the job to the nearest mechanic first, then the next one on decline', async () => {
    const near = await seedProvider(t, { phone: '0700000001', type: 'mechanic', ...north(1) });
    const far = await seedProvider(t, { phone: '0700000002', type: 'mechanic', ...north(4) });
    await seedProvider(t, { phone: '0700000003', type: 'mechanic', ...north(60) }); // out of range
    await seedProvider(t, { phone: '0700000004', type: 'mechanic', ...north(0.5), online: false });
    await seedProvider(t, { phone: '0700000005', type: 'fuel_station', ...north(0.2) }); // wrong type

    const driver = await signIn(t, '0772100100');
    const created = await call<ServiceRequestDTO>(t.app, {
      method: 'POST',
      url: '/v1/requests',
      token: driver.accessToken,
      payload: breakdown,
    });
    expect(created.status).toBe(201);
    expect(created.body.status).toBe('searching');
    expect(created.body.code).toMatch(/^OK-[A-Z0-9]{6}$/);

    const nearOffers = await offersFor(near.session.accessToken);
    expect(nearOffers).toHaveLength(1);
    expect(nearOffers[0]!.distanceM).toBeGreaterThan(900);
    expect(nearOffers[0]!.distanceM).toBeLessThan(1100);
    expect(await offersFor(far.session.accessToken)).toHaveLength(0);
    expect(t.realtime.eventsFor(`provider:${near.provider.id}`, 'offer:new')).toHaveLength(1);

    const declined = await call(t.app, {
      method: 'POST',
      url: `/v1/provider/offers/${nearOffers[0]!.id}/decline`,
      token: near.session.accessToken,
    });
    expect(declined.status).toBe(204);
    expect(await offersFor(far.session.accessToken)).toHaveLength(1);
  });

  it('runs a job from acceptance to a rating', async () => {
    const mech = await seedProvider(t, { phone: '0700000011', type: 'mechanic', ...north(2) });
    const driver = await signIn(t, '0772100200');
    const { body: request } = await call<ServiceRequestDTO>(t.app, {
      method: 'POST',
      url: '/v1/requests',
      token: driver.accessToken,
      payload: breakdown,
    });

    const [offer] = await offersFor(mech.session.accessToken);
    const accepted = await call<ServiceRequestDTO>(t.app, {
      method: 'POST',
      url: `/v1/provider/offers/${offer!.id}/accept`,
      token: mech.session.accessToken,
    });
    expect(accepted.status).toBe(200);
    expect(accepted.body.status).toBe('accepted');
    expect(accepted.body.customer?.phone).toBe('+256772100200');

    const seenByDriver = await call<ServiceRequestDTO>(t.app, {
      method: 'GET',
      url: `/v1/requests/${request.id}`,
      token: driver.accessToken,
    });
    expect(seenByDriver.body.provider?.id).toBe(mech.provider.id);
    expect(seenByDriver.body.provider?.location).not.toBeNull();
    expect(t.push.sent.some((p) => p.message.title === 'Help is on the way')).toBe(true);

    // Steps cannot be skipped.
    const skip = await call(t.app, {
      method: 'POST',
      url: `/v1/provider/jobs/${request.id}/status`,
      token: mech.session.accessToken,
      payload: { status: 'completed' },
    });
    expect(skip.status).toBe(409);

    for (const status of ['en_route', 'arrived', 'in_progress'] as const) {
      const res = await call(t.app, {
        method: 'POST',
        url: `/v1/provider/jobs/${request.id}/status`,
        token: mech.session.accessToken,
        payload: { status },
      });
      expect(res.body.status).toBe(status);
    }

    // The driver can no longer cancel once work has started.
    const lateCancel = await call(t.app, {
      method: 'POST',
      url: `/v1/requests/${request.id}/cancel`,
      token: driver.accessToken,
      payload: {},
    });
    expect(lateCancel.status).toBe(409);

    await call(t.app, {
      method: 'POST',
      url: `/v1/provider/jobs/${request.id}/bill`,
      token: mech.session.accessToken,
      // On top of the typical 30,000 diagnosis fee.
      payload: { repair: 15_000 },
    });
    const cash = await call<ServiceRequestDTO>(t.app, {
      method: 'POST',
      url: `/v1/requests/${request.id}/pay`,
      token: driver.accessToken,
      payload: { method: 'cash' },
    });
    expect(cash.body.bill).toMatchObject({ amount: 45_000, method: 'cash', paidAt: null });
    await call(t.app, {
      method: 'POST',
      url: `/v1/provider/jobs/${request.id}/cash`,
      token: mech.session.accessToken,
    });
    const done = await call<ServiceRequestDTO>(t.app, {
      method: 'POST',
      url: `/v1/provider/jobs/${request.id}/status`,
      token: mech.session.accessToken,
      payload: { status: 'completed' },
    });
    expect(done.body.status).toBe('completed');
    expect(done.body.finalAmount).toBe(45_000);
    expect(done.body.events.map((e) => e.status)).toEqual([
      'searching',
      'accepted',
      'en_route',
      'arrived',
      'in_progress',
      'completed',
    ]);

    const rated = await call<ServiceRequestDTO>(t.app, {
      method: 'POST',
      url: `/v1/requests/${request.id}/rate`,
      token: driver.accessToken,
      payload: { score: 4, comment: 'Quick and honest' },
    });
    expect(rated.body.rating).toEqual({ score: 4, comment: 'Quick and honest' });

    const again = await call(t.app, {
      method: 'POST',
      url: `/v1/requests/${request.id}/rate`,
      token: driver.accessToken,
      payload: { score: 5 },
    });
    expect(again.status).toBe(409);

    const stats = await call(t.app, { method: 'GET', url: '/v1/provider/stats', token: mech.session.accessToken });
    expect(stats.body).toMatchObject({ jobsCompleted: 1, ratingCount: 1, ratingAvg: 4, earningsToday: 45_000 });
  });

  it('lets only one provider win a job', async () => {
    const wide = await createTestApp({ DISPATCH_BATCH_SIZE: '3' });
    try {
      await raceForJob(wide);
    } finally {
      await wide.close();
    }
  });

  it('re-offers a job to providers who lost the race when it returns to the pool', async () => {
    const wide = await createTestApp({ DISPATCH_BATCH_SIZE: '3' });
    try {
      const { a, b, request } = await raceForJob(wide);
      const winner = (await offersIn(wide, a.session.accessToken)).length === 0 ? a : b;
      const loser = winner === a ? b : a;
      const res = await call(wide.app, {
        method: 'POST',
        url: `/v1/provider/jobs/${request.id}/cancel`,
        token: winner.session.accessToken,
        payload: {},
      });
      expect(res.status).toBe(200);
      expect(await offersIn(wide, loser.session.accessToken)).toHaveLength(1);
      expect(await offersIn(wide, winner.session.accessToken)).toHaveLength(0);
    } finally {
      await wide.close();
    }
  });

  async function offersIn(app: TestApp, token: string) {
    return (await call<OfferDTO[]>(app.app, { method: 'GET', url: '/v1/provider/offers', token })).body;
  }

  async function raceForJob(t: TestApp) {
    await resetDatabase(t.app);

    const a = await seedProvider(t, { phone: '0700000021', type: 'tow_operator', ...north(1) });
    const b = await seedProvider(t, { phone: '0700000022', type: 'tow_operator', ...north(2) });
    const driver = await signIn(t, '0772100300');
    const { body: request } = await call<ServiceRequestDTO>(t.app, {
      method: 'POST',
      url: '/v1/requests',
      token: driver.accessToken,
      payload: {
        service: 'tow',
        pickup: { location: KAMPALA, address: null },
        dropoff: { location: north(8), address: 'Bwaise garage' },
      },
    });
    expect(request.estimate?.low).toBeGreaterThan(150_000);
    expect(request.job).toBe('tow');
    expect(request.pricingMode).toBe('fixed');

    const [offerA] = await offersIn(t, a.session.accessToken);
    const [offerB] = await offersIn(t, b.session.accessToken);
    const results = await Promise.all([
      call(t.app, { method: 'POST', url: `/v1/provider/offers/${offerA!.id}/accept`, token: a.session.accessToken }),
      call(t.app, { method: 'POST', url: `/v1/provider/offers/${offerB!.id}/accept`, token: b.session.accessToken }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    return { a, b, request };
  }

  it('allows one open request per driver', async () => {
    const driver = await signIn(t, '0772100400');
    const first = await call(t.app, {
      method: 'POST',
      url: '/v1/requests',
      token: driver.accessToken,
      payload: breakdown,
    });
    expect(first.status).toBe(201);
    const second = await call(t.app, {
      method: 'POST',
      url: '/v1/requests',
      token: driver.accessToken,
      payload: breakdown,
    });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('active_request_exists');
  });

  it('moves on when an offer lapses and gives up after the search timeout', async () => {
    const near = await seedProvider(t, { phone: '0700000031', type: 'fuel_station', ...north(1) });
    const far = await seedProvider(t, { phone: '0700000032', type: 'fuel_station', ...north(3) });
    const driver = await signIn(t, '0772100500');
    const { body: request } = await call<ServiceRequestDTO>(t.app, {
      method: 'POST',
      url: '/v1/requests',
      token: driver.accessToken,
      payload: { service: 'fuel', fuel: { fuelType: 'petrol', litres: 10 }, pickup: { location: KAMPALA } },
    });

    await t.app.ctx.db
      .update(requestOffers)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(requestOffers.providerId, near.provider.id));
    await t.app.services.requests.dispatcher.sweep();

    expect(t.realtime.eventsFor(`provider:${near.provider.id}`, 'offer:closed')).toHaveLength(1);
    expect(await offersFor(far.session.accessToken)).toHaveLength(1);

    await t.app.ctx.db.execute(
      sql`update service_requests set created_at = now() - interval '1 hour' where id = ${request.id}`,
    );
    await t.app.services.requests.dispatcher.sweep();

    const final = await call<ServiceRequestDTO>(t.app, {
      method: 'GET',
      url: `/v1/requests/${request.id}`,
      token: driver.accessToken,
    });
    expect(final.body.status).toBe('expired');
    expect(await offersFor(far.session.accessToken)).toHaveLength(0);
  });

  it('puts a job back in the pool when the provider pulls out', async () => {
    const first = await seedProvider(t, { phone: '0700000041', type: 'mechanic', ...north(1) });
    const second = await seedProvider(t, { phone: '0700000042', type: 'mechanic', ...north(2) });
    const driver = await signIn(t, '0772100600');
    const { body: request } = await call<ServiceRequestDTO>(t.app, {
      method: 'POST',
      url: '/v1/requests',
      token: driver.accessToken,
      payload: breakdown,
    });
    const [offer] = await offersFor(first.session.accessToken);
    await call(t.app, {
      method: 'POST',
      url: `/v1/provider/offers/${offer!.id}/accept`,
      token: first.session.accessToken,
    });

    const cancelled = await call(t.app, {
      method: 'POST',
      url: `/v1/provider/jobs/${request.id}/cancel`,
      token: first.session.accessToken,
      payload: { reason: 'Puncture on the way' },
    });
    expect(cancelled.status).toBe(200);

    const now = await call<ServiceRequestDTO>(t.app, {
      method: 'GET',
      url: `/v1/requests/${request.id}`,
      token: driver.accessToken,
    });
    expect(now.body.status).toBe('searching');
    expect(now.body.provider).toBeNull();
    expect(await offersFor(second.session.accessToken)).toHaveLength(1);
    expect(await offersFor(first.session.accessToken)).toHaveLength(0);
  });

  it('relays live location to the other side of an active job', async () => {
    const mech = await seedProvider(t, { phone: '0700000051', type: 'mechanic', ...north(1) });
    const driver = await signIn(t, '0772100700');
    const { body: request } = await call<ServiceRequestDTO>(t.app, {
      method: 'POST',
      url: '/v1/requests',
      token: driver.accessToken,
      payload: breakdown,
    });
    const [offer] = await offersFor(mech.session.accessToken);
    await call(t.app, {
      method: 'POST',
      url: `/v1/provider/offers/${offer!.id}/accept`,
      token: mech.session.accessToken,
    });

    const ping = await call(t.app, {
      method: 'POST',
      url: '/v1/provider/location',
      token: mech.session.accessToken,
      payload: { ...north(0.5), heading: 180 },
    });
    expect(ping.status).toBe(204);
    const relayed = t.realtime.eventsFor(`request:${request.id}`, 'request:location');
    expect(relayed.at(-1)?.payload).toMatchObject({ role: 'provider', heading: 180 });

    const [row] = await t.app.ctx.db.select().from(providers).where(eq(providers.id, mech.provider.id));
    expect(row!.liveLocation!.lat).toBeCloseTo(north(0.5).lat, 5);
  });
});
