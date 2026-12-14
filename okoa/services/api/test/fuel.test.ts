import type { FuelStationOptionDTO, OfferDTO, ProviderProfileDTO, ServiceRequestDTO } from '@okoa/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { call, createTestApp, KAMPALA, north, resetDatabase, seedProvider, signIn, type TestApp } from './helpers';

let t: TestApp;

beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());
beforeEach(() => resetDatabase(t.app));

const pickup = { location: KAMPALA, address: 'Bombo Road' };
const petrol = { fuelType: 'petrol', litres: 10 } as const;

async function stations(token: string, fuelType = 'petrol', litres = 10) {
  return call<FuelStationOptionDTO[]>(t.app, {
    method: 'GET',
    url: `/v1/requests/fuel-stations?lat=${KAMPALA.lat}&lng=${KAMPALA.lng}&fuelType=${fuelType}&litres=${litres}`,
    token,
  });
}

async function offers(token: string) {
  return (await call<OfferDTO[]>(t.app, { method: 'GET', url: '/v1/provider/offers', token })).body;
}

describe('ordering fuel from a chosen station', () => {
  it('prices each station by its pump price and distance, and says why others cannot take the order', async () => {
    const open = await seedProvider(t, {
      phone: '0700000601',
      type: 'fuel_station',
      name: 'Open Station',
      ...north(2),
      rates: { fuelDelivery: 8_000, fuelDeliveryPerKm: 1_000 },
      fuelPrices: { petrol: 5_000, diesel: 4_800 },
    });
    await seedProvider(t, {
      phone: '0700000602',
      type: 'fuel_station',
      name: 'Closed Station',
      ...north(1),
      online: false,
    });
    const dry = await seedProvider(t, { phone: '0700000603', type: 'fuel_station', name: 'Dry Station', ...north(3) });
    await seedProvider(t, {
      phone: '0700000604',
      type: 'fuel_station',
      name: 'Pumps Only',
      ...north(0.5),
      offersMobileService: false,
    });

    // The station marks petrol out of stock from its app.
    const stock = await call<ProviderProfileDTO>(t.app, {
      method: 'PATCH',
      url: '/v1/provider',
      token: dry.session.accessToken,
      payload: { fuelOutOfStock: ['petrol'] },
    });
    expect(stock.body.fuelOutOfStock).toEqual(['petrol']);

    const driver = await signIn(t, '0772600100');
    const res = await stations(driver.accessToken);
    expect(res.status).toBe(200);
    expect(res.body.map((s) => [s.provider.businessName, s.available, s.unavailableReason])).toEqual([
      ['Open Station', true, null],
      ['Pumps Only', false, 'Does not deliver fuel'],
      ['Closed Station', false, 'Not taking orders right now'],
      ['Dry Station', false, 'Petrol is out of stock'],
    ]);

    // 10 litres at 5,000, plus 8,000 and 1,000 a km for about 2.6 km by road.
    const [best] = res.body;
    expect(best!.pricePerLitre).toBe(5_000);
    expect(best!.quote?.amount).toBe(50_000 + 8_000 + 3_000);
    expect(best!.quote?.lines.at(-1)?.label).toMatch(/^Delivery, 2\.6 km$/);

    // Diesel is still in stock at the dry station.
    const diesel = await stations(driver.accessToken, 'diesel');
    expect(diesel.body.find((s) => s.provider.id === dry.provider.id)?.available).toBe(true);
    expect(diesel.body.find((s) => s.provider.id === open.provider.id)?.quote?.amount).toBe(48_000 + 11_000);
  });

  it('sends the order only to the chosen station, at the price shown', async () => {
    const chosen = await seedProvider(t, {
      phone: '0700000611',
      type: 'fuel_station',
      ...north(2),
      rates: { fuelDelivery: 8_000, fuelDeliveryPerKm: 1_000 },
      fuelPrices: { petrol: 5_000 },
    });
    const nearer = await seedProvider(t, { phone: '0700000612', type: 'fuel_station', ...north(0.5) });
    const driver = await signIn(t, '0772600200');

    const created = await call<ServiceRequestDTO>(t.app, {
      method: 'POST',
      url: '/v1/requests',
      token: driver.accessToken,
      payload: { service: 'fuel', fuel: petrol, providerId: chosen.provider.id, pickup },
    });
    expect(created.status).toBe(201);
    expect(created.body.requestedProvider).toEqual({
      id: chosen.provider.id,
      businessName: chosen.provider.businessName,
    });
    expect(created.body.estimate).toMatchObject({ low: 61_000, high: 61_000 });
    // Fuel has no driver service fee.
    expect(created.body.customerFee).toBeNull();

    expect(await offers(nearer.session.accessToken)).toHaveLength(0);
    const [offer] = await offers(chosen.session.accessToken);
    expect(offer!.quote.amount).toBe(61_000);
    expect(offer!.pairingFee).toBe(0);
  });

  it('tells the driver to choose another station when theirs declines', async () => {
    const chosen = await seedProvider(t, { phone: '0700000621', type: 'fuel_station', ...north(1) });
    const other = await seedProvider(t, { phone: '0700000622', type: 'fuel_station', ...north(1.5) });
    const driver = await signIn(t, '0772600300');
    const { body: request } = await call<ServiceRequestDTO>(t.app, {
      method: 'POST',
      url: '/v1/requests',
      token: driver.accessToken,
      payload: { service: 'fuel', fuel: petrol, providerId: chosen.provider.id, pickup },
    });

    const [offer] = await offers(chosen.session.accessToken);
    await call(t.app, {
      method: 'POST',
      url: `/v1/provider/offers/${offer!.id}/decline`,
      token: chosen.session.accessToken,
    });

    const after = await call<ServiceRequestDTO>(t.app, {
      method: 'GET',
      url: `/v1/requests/${request.id}`,
      token: driver.accessToken,
    });
    expect(after.body.status).toBe('expired');
    expect(t.push.sent.at(-1)?.message.title).toBe('Choose another station');
    // It is not passed on to a station the driver did not pick.
    expect(await offers(other.session.accessToken)).toHaveLength(0);
  });

  it('refuses a station that is not taking orders', async () => {
    const station = await seedProvider(t, { phone: '0700000631', type: 'fuel_station', ...north(1), online: false });
    const driver = await signIn(t, '0772600400');
    const res = await call(t.app, {
      method: 'POST',
      url: '/v1/requests',
      token: driver.accessToken,
      payload: { service: 'fuel', fuel: petrol, providerId: station.provider.id, pickup },
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('station_unavailable');
    expect(res.body.error.message).toContain('Not taking orders right now. Choose another station.');
  });
});

describe('breakdowns', () => {
  it('sends electrical faults to electricians and mechanics, and shows who is online nearby', async () => {
    await seedProvider(t, { phone: '0700000641', type: 'auto_electrician', ...north(3) });
    const mech = await seedProvider(t, { phone: '0700000642', type: 'mechanic', ...north(1) });
    await seedProvider(t, { phone: '0700000643', type: 'auto_electrician', ...north(2), online: false });
    const tower = await seedProvider(t, { phone: '0700000644', type: 'tow_operator', ...north(0.5) });
    const driver = await signIn(t, '0772600500');

    const estimate = await call(t.app, {
      method: 'POST',
      url: '/v1/requests/estimate',
      token: driver.accessToken,
      payload: { service: 'mechanic', issue: 'electrical', pickup: KAMPALA },
    });
    expect(estimate.status).toBe(200);
    expect(estimate.body).toMatchObject({ job: 'repair', mode: 'estimate', customerFee: 3_000 });
    // The online electrician and the mechanic; not the offline one or the tow truck.
    expect(estimate.body.nearby.online).toBe(2);
    expect(estimate.body.nearby.nearestM).toBeGreaterThan(900);
    expect(estimate.body.nearby.nearestM).toBeLessThan(1_200);

    const tow = await call(t.app, {
      method: 'POST',
      url: '/v1/requests/estimate',
      token: driver.accessToken,
      payload: { service: 'tow', issue: 'accident', pickup: KAMPALA, dropoff: north(5) },
    });
    expect(tow.body.nearby.online).toBe(1);
    expect(tow.body.customerFee).toBe(0);

    await call(t.app, {
      method: 'POST',
      url: '/v1/requests',
      token: driver.accessToken,
      payload: { service: 'mechanic', issue: 'electrical', pickup },
    });
    // The nearest of them is asked first; tow trucks are not.
    expect(await offers(mech.session.accessToken)).toHaveLength(1);
    expect(await offers(tower.session.accessToken)).toHaveLength(0);
  });
});
