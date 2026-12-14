import type { PlaceDTO } from '@okoa/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { providers } from '../src/db/schema';
import { call, createTestApp, KAMPALA, north, resetDatabase, seedProvider, signIn, type TestApp } from './helpers';

let t: TestApp;

beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());
beforeEach(() => resetDatabase(t.app));

describe('nearby places', () => {
  it('lists verified businesses of a type, nearest first', async () => {
    await seedProvider(t, { phone: '0700000101', type: 'fuel_station', name: 'Far Fuel', ...north(6) });
    await seedProvider(t, { phone: '0700000102', type: 'fuel_station', name: 'Near Fuel', ...north(1) });
    await seedProvider(t, { phone: '0700000103', type: 'fuel_station', name: 'Very Far Fuel', ...north(80) });
    const pending = await seedProvider(t, {
      phone: '0700000104',
      type: 'fuel_station',
      name: 'Unverified',
      ...north(0.5),
    });
    await t.app.ctx.db.update(providers).set({ status: 'pending_review' }).where(eq(providers.id, pending.provider.id));
    await seedProvider(t, { phone: '0700000105', type: 'spare_parts', name: 'Parts', ...north(0.3) });

    const driver = await signIn(t, '0772200100');
    const res = await call<PlaceDTO[]>(t.app, {
      method: 'GET',
      url: `/v1/places?type=fuel_station&lat=${KAMPALA.lat}&lng=${KAMPALA.lng}&radiusKm=20`,
      token: driver.accessToken,
    });
    expect(res.status).toBe(200);
    expect(res.body.map((p) => p.businessName)).toEqual(['Near Fuel', 'Far Fuel']);
    expect(res.body[0]!.verified).toBe(true);
    expect(res.body[0]!.location.lat).toBeCloseTo(north(1).lat, 5);
  });

  it('finds washing bays near the driver', async () => {
    await seedProvider(t, { phone: '0700000131', type: 'car_wash', name: 'Kololo Car Wash', ...north(2) });
    await seedProvider(t, { phone: '0700000132', type: 'car_wash', name: 'Bukoto Wash Bay', ...north(1) });
    await seedProvider(t, { phone: '0700000133', type: 'mechanic', name: 'Not A Wash', ...north(0.5) });
    const driver = await signIn(t, '0772200400');
    const res = await call<PlaceDTO[]>(t.app, {
      method: 'GET',
      url: `/v1/places?type=car_wash&lat=${KAMPALA.lat}&lng=${KAMPALA.lng}`,
      token: driver.accessToken,
    });
    expect(res.status).toBe(200);
    expect(res.body.map((p) => p.businessName)).toEqual(['Bukoto Wash Bay', 'Kololo Car Wash']);
    expect(res.body[0]).toMatchObject({ type: 'car_wash', fuelOutOfStock: [] });
  });

  it('filters by name or service', async () => {
    await seedProvider(t, { phone: '0700000111', type: 'mechanic', name: 'Kisementi Motors', ...north(1) });
    await seedProvider(t, { phone: '0700000112', type: 'mechanic', name: 'Nsambya Auto Clinic', ...north(2) });
    const driver = await signIn(t, '0772200200');
    const res = await call<PlaceDTO[]>(t.app, {
      method: 'GET',
      url: `/v1/places?type=mechanic&lat=${KAMPALA.lat}&lng=${KAMPALA.lng}&q=nsambya`,
      token: driver.accessToken,
    });
    expect(res.body.map((p) => p.businessName)).toEqual(['Nsambya Auto Clinic']);
  });

  it('returns details with reviews and distance', async () => {
    const { provider } = await seedProvider(t, { phone: '0700000121', type: 'tyre_service', ...north(2) });
    const driver = await signIn(t, '0772200300');
    const res = await call(t.app, {
      method: 'GET',
      url: `/v1/places/${provider.id}?lat=${KAMPALA.lat}&lng=${KAMPALA.lng}`,
      token: driver.accessToken,
    });
    expect(res.status).toBe(200);
    expect(res.body.distanceM).toBeGreaterThan(1900);
    expect(res.body.reviews).toEqual([]);

    const missing = await call(t.app, { method: 'GET', url: '/v1/places/not-a-uuid', token: driver.accessToken });
    expect(missing.status).toBe(404);
  });
});
