import type { DeviceSessionDTO, OfferDTO, OrderDTO, ServiceRequestDTO, VehicleDTO } from '@okoa/shared';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { otpCodes } from '../src/db/schema';
import {
  call,
  CONSOLE_HEADERS,
  createStaff,
  createTestApp,
  KAMPALA,
  north,
  resetDatabase,
  seedProvider,
  signIn,
  staffLogin,
  type TestApp,
} from './helpers';

let t: TestApp;

beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());
beforeEach(() => resetDatabase(t.app));

const get = (url: string, token: string) => call(t.app, { method: 'GET', url, token });
const post = (url: string, token: string, payload: Record<string, unknown> = {}) =>
  call(t.app, { method: 'POST', url, token, payload });

/** Signs the same person in on another phone without a second SMS code. */
async function secondDevice(userId: string, device = 'Second phone') {
  return t.app.services.auth.issue({ sub: userId, kind: 'user' }, { device });
}

const breakdown = {
  service: 'mechanic',
  issue: 'overheating',
  pickup: { location: KAMPALA, address: 'Kampala Road' },
  vehicle: { make: 'Toyota', model: 'Premio', plate: 'UBA 123X', vehicleClass: 'car' },
};

describe('signed-in devices', () => {
  it('lists every device and signs one out from another', async () => {
    const first = await signIn(t, '0772600100');
    const second = await secondDevice(first.user.id);

    const listed = await call<DeviceSessionDTO[]>(t.app, {
      method: 'GET',
      url: '/v1/auth/sessions',
      token: first.accessToken,
    });
    expect(listed.status).toBe(200);
    expect(listed.body).toHaveLength(2);
    expect(listed.body[0]).toMatchObject({ current: true });
    expect(listed.body[1]).toMatchObject({ id: second.sid, device: 'Second phone', current: false });

    const ended = await call(t.app, {
      method: 'DELETE',
      url: `/v1/auth/sessions/${second.sid}`,
      token: first.accessToken,
    });
    expect(ended.status).toBe(204);

    // The other phone is out straight away, not when its access token expires.
    expect((await get('/v1/me', second.accessToken)).status).toBe(401);
    const refreshed = await call(t.app, {
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: { refreshToken: second.refreshToken },
    });
    expect(refreshed.status).toBe(401);
    expect((await get('/v1/me', first.accessToken)).status).toBe(200);
  });

  it('keeps a sign-in alive across token refreshes', async () => {
    const session = await signIn(t, '0772600150');
    const refreshed = await call(t.app, {
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: { refreshToken: session.refreshToken },
    });
    // The old access token belongs to the same sign-in, so requests already in flight still succeed.
    expect((await get('/v1/me', session.accessToken)).status).toBe(200);
    expect((await get('/v1/me', refreshed.body.accessToken)).status).toBe(200);

    const devices = await get('/v1/auth/sessions', refreshed.body.accessToken);
    expect(devices.body).toHaveLength(1);
  });

  it('signs out every other device at once', async () => {
    const here = await signIn(t, '0772600200');
    const phone = await secondDevice(here.user.id, 'Old phone');
    const tablet = await secondDevice(here.user.id, 'Tablet');

    const res = await post('/v1/auth/sessions/sign-out-others', here.accessToken);
    expect(res.body).toEqual({ signedOut: 2 });
    expect((await get('/v1/me', phone.accessToken)).status).toBe(401);
    expect((await get('/v1/me', tablet.accessToken)).status).toBe(401);
    expect((await get('/v1/me', here.accessToken)).status).toBe(200);
  });

  it("does not let anyone end someone else's sign-in", async () => {
    const victim = await signIn(t, '0772600300');
    const other = await signIn(t, '0772600301');
    const victimSid = t.app.jwt.decode<{ sid: string }>(victim.accessToken)!.sid;

    const res = await call(t.app, {
      method: 'DELETE',
      url: `/v1/auth/sessions/${victimSid}`,
      token: other.accessToken,
    });
    expect(res.status).toBe(404);
    expect((await get('/v1/me', victim.accessToken)).status).toBe(200);
  });

  it('ends the access token when the app signs out', async () => {
    const session = await signIn(t, '0772600400');
    const out = await call(t.app, {
      method: 'POST',
      url: '/v1/auth/logout',
      payload: { refreshToken: session.refreshToken },
    });
    expect(out.status).toBe(204);
    expect((await get('/v1/me', session.accessToken)).status).toBe(401);
  });
});

describe('console sign-in', () => {
  const sessionCookie = (res: { headers: Record<string, unknown> }) => {
    const header = res.headers['set-cookie'];
    const cookies = Array.isArray(header) ? header : [header];
    return cookies.find((c): c is string => typeof c === 'string' && c.startsWith('okoa_console='));
  };

  it('keeps the refresh token in an httpOnly cookie the page cannot read', async () => {
    await createStaff(t, 'ops@example.com', 'correct horse battery');
    const login = await t.app.inject({
      method: 'POST',
      url: '/v1/admin/auth/login',
      headers: CONSOLE_HEADERS,
      payload: { email: 'ops@example.com', password: 'correct horse battery' },
    });
    expect(login.statusCode).toBe(200);
    const body = login.json();
    expect(body).not.toHaveProperty('refreshToken');
    expect(body.staff.email).toBe('ops@example.com');

    const cookie = sessionCookie(login);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Path=\/v1\/admin\/auth/);
    const value = cookie!.split(';')[0]!;

    // Without the console header the cookie alone is not enough.
    const bare = await t.app.inject({ method: 'POST', url: '/v1/admin/auth/refresh', headers: { cookie: value } });
    expect(bare.statusCode).toBe(403);

    const refreshed = await t.app.inject({
      method: 'POST',
      url: '/v1/admin/auth/refresh',
      headers: { ...CONSOLE_HEADERS, cookie: value },
    });
    expect(refreshed.statusCode).toBe(200);
    expect(refreshed.json().staff.email).toBe('ops@example.com');
    const rotated = sessionCookie(refreshed)!.split(';')[0]!;
    expect(rotated).not.toBe(value);

    const out = await t.app.inject({
      method: 'POST',
      url: '/v1/admin/auth/logout',
      headers: { ...CONSOLE_HEADERS, cookie: rotated },
    });
    expect(out.statusCode).toBe(204);
    expect((await get('/v1/admin/stats', refreshed.json().accessToken)).status).toBe(401);

    const after = await t.app.inject({
      method: 'POST',
      url: '/v1/admin/auth/refresh',
      headers: { ...CONSOLE_HEADERS, cookie: rotated },
    });
    expect(after.statusCode).toBe(401);
  });

  it('does not accept a driver refresh token as a console session', async () => {
    const driver = await signIn(t, '0772600500');
    const res = await t.app.inject({
      method: 'POST',
      url: '/v1/admin/auth/refresh',
      headers: { ...CONSOLE_HEADERS, cookie: `okoa_console=${driver.refreshToken}` },
    });
    expect(res.statusCode).toBe(401);
  });

  it('locks an email after five wrong passwords, known or not', async () => {
    await createStaff(t, 'ops@example.com', 'correct horse battery');

    for (let i = 0; i < 5; i++) {
      expect((await staffLogin(t, 'ops@example.com', `wrong guess ${i}`)).status).toBe(401);
      expect((await staffLogin(t, 'nobody@example.com', `wrong guess ${i}`)).status).toBe(401);
    }
    const right = await staffLogin(t, 'ops@example.com', 'correct horse battery');
    expect(right.status).toBe(429);
    expect((await staffLogin(t, 'nobody@example.com', 'anything at all')).status).toBe(429);
  });
});

describe('deleting an account', () => {
  it('removes personal details and signs out every device', async () => {
    const driver = await signIn(t, '0772600600', 'Grace Nakato');
    const other = await secondDevice(driver.user.id);
    await call<VehicleDTO>(t.app, {
      method: 'POST',
      url: '/v1/me/vehicles',
      token: driver.accessToken,
      payload: { make: 'Toyota', model: 'Wish', plate: 'UBB 456Y', vehicleClass: 'car' },
    });

    const res = await call(t.app, { method: 'DELETE', url: '/v1/me', token: driver.accessToken });
    expect(res.status).toBe(204);
    expect((await get('/v1/me', driver.accessToken)).status).toBe(401);
    expect((await get('/v1/me', other.accessToken)).status).toBe(401);

    // The number is free again and starts a brand-new account.
    await t.app.ctx.db.delete(otpCodes);
    const again = await signIn(t, '0772600600');
    expect(again.isNewUser).toBe(true);
    expect(again.user.id).not.toBe(driver.user.id);
    expect((await get('/v1/me/vehicles', again.accessToken)).body).toEqual([]);
  });

  it('waits until open requests are finished', async () => {
    await seedProvider(t, { phone: '0700600001', type: 'mechanic', ...north(1) });
    const driver = await signIn(t, '0772600700');
    await post('/v1/requests', driver.accessToken, breakdown);

    const res = await call(t.app, { method: 'DELETE', url: '/v1/me', token: driver.accessToken });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('account_in_use');
  });

  it('refuses while the number runs a business', async () => {
    const owner = await seedProvider(t, { phone: '0700600002', type: 'mechanic', ...north(1) });
    const res = await call(t.app, { method: 'DELETE', url: '/v1/me', token: owner.session.accessToken });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('owns_business');
  });
});

describe("other people's data", () => {
  it("keeps drivers out of each other's requests, orders and vehicles", async () => {
    await seedProvider(t, { phone: '0700600101', type: 'mechanic', ...north(1) });
    const shop = await seedProvider(t, { phone: '0700600102', type: 'spare_parts', ...north(2) });
    const owner = await signIn(t, '0772600800');
    const stranger = await signIn(t, '0772600801');

    const request = (await post('/v1/requests', owner.accessToken, breakdown)).body as ServiceRequestDTO;
    const item = (
      await post('/v1/provider/catalog', shop.session.accessToken, {
        kind: 'part',
        category: 'brakes',
        name: 'Brake pads (front)',
        condition: 'new',
        price: 85_000,
        stock: 3,
      })
    ).body;
    const order = (
      await post('/v1/orders', owner.accessToken, { lines: [{ itemId: item.id, quantity: 1 }], fulfilment: 'pickup' })
    ).body as OrderDTO;
    const vehicle = (
      await post('/v1/me/vehicles', owner.accessToken, {
        make: 'Toyota',
        model: 'Wish',
        plate: 'UBB 456Y',
        vehicleClass: 'car',
      })
    ).body as VehicleDTO;

    expect((await get(`/v1/requests/${request.id}`, stranger.accessToken)).status).toBe(404);
    expect((await post(`/v1/requests/${request.id}/cancel`, stranger.accessToken)).status).toBe(404);
    expect((await post(`/v1/requests/${request.id}/rate`, stranger.accessToken, { score: 1 })).status).toBe(404);
    expect((await get(`/v1/orders/${order.id}`, stranger.accessToken)).status).toBe(404);
    expect((await post(`/v1/orders/${order.id}/cancel`, stranger.accessToken)).status).toBe(404);
    const removed = await call(t.app, {
      method: 'DELETE',
      url: `/v1/me/vehicles/${vehicle.id}`,
      token: stranger.accessToken,
    });
    expect(removed.status).toBe(404);

    expect((await get('/v1/requests', stranger.accessToken)).body).toEqual([]);
    expect((await get('/v1/orders', stranger.accessToken)).body).toEqual([]);
    expect((await get('/v1/me/vehicles', stranger.accessToken)).body).toEqual([]);

    // The owner still has everything.
    expect((await get(`/v1/requests/${request.id}`, owner.accessToken)).status).toBe(200);
    expect((await get(`/v1/orders/${order.id}`, owner.accessToken)).status).toBe(200);
  });

  it("keeps partners out of each other's offers, jobs, orders and catalogue", async () => {
    const mine = await seedProvider(t, { phone: '0700600201', type: 'mechanic', ...north(1) });
    const rival = await seedProvider(t, { phone: '0700600202', type: 'mechanic', ...north(30), online: false });
    const shop = await seedProvider(t, { phone: '0700600203', type: 'spare_parts', ...north(2) });
    const rivalShop = await seedProvider(t, { phone: '0700600204', type: 'spare_parts', ...north(3) });
    const driver = await signIn(t, '0772600900');

    const request = (await post('/v1/requests', driver.accessToken, breakdown)).body as ServiceRequestDTO;
    const [offer] = (await get('/v1/provider/offers', mine.session.accessToken)).body as OfferDTO[];
    expect(offer).toBeDefined();

    const rivalToken = rival.session.accessToken;
    expect((await post(`/v1/provider/offers/${offer!.id}/accept`, rivalToken)).status).toBe(404);
    expect((await post(`/v1/provider/offers/${offer!.id}/accept`, mine.session.accessToken)).status).toBe(200);
    expect((await get(`/v1/provider/jobs/${request.id}`, rivalToken)).status).toBe(404);
    expect((await post(`/v1/provider/jobs/${request.id}/status`, rivalToken, { status: 'en_route' })).status).toBe(404);
    expect((await post(`/v1/provider/jobs/${request.id}/bill`, rivalToken, { repair: 1 })).status).toBe(404);
    expect((await get('/v1/provider/jobs', rivalToken)).body).toEqual([]);

    const item = (
      await post('/v1/provider/catalog', shop.session.accessToken, {
        kind: 'part',
        category: 'brakes',
        name: 'Brake pads (front)',
        condition: 'new',
        price: 85_000,
        stock: 3,
      })
    ).body;
    const order = (
      await post('/v1/orders', driver.accessToken, { lines: [{ itemId: item.id, quantity: 1 }], fulfilment: 'pickup' })
    ).body as OrderDTO;

    const rivalShopToken = rivalShop.session.accessToken;
    const edit = await call(t.app, {
      method: 'PATCH',
      url: `/v1/provider/catalog/${item.id}`,
      token: rivalShopToken,
      payload: { price: 50_000 },
    });
    expect(edit.status).toBe(404);
    const drop = await call(t.app, { method: 'DELETE', url: `/v1/provider/catalog/${item.id}`, token: rivalShopToken });
    expect(drop.status).toBe(404);
    expect((await post(`/v1/provider/orders/${order.id}/status`, rivalShopToken, { status: 'accepted' })).status).toBe(
      404,
    );
    expect((await get('/v1/provider/orders', rivalShopToken)).body).toEqual([]);
  });

  it("shows a shop the customer's number only while the order is open", async () => {
    const shop = await seedProvider(t, { phone: '0700600301', type: 'spare_parts', ...north(2) });
    const driver = await signIn(t, '0772601000');
    const item = (
      await post('/v1/provider/catalog', shop.session.accessToken, {
        kind: 'part',
        category: 'brakes',
        name: 'Brake pads (front)',
        condition: 'new',
        price: 85_000,
        stock: 3,
      })
    ).body;
    const order = (
      await post('/v1/orders', driver.accessToken, { lines: [{ itemId: item.id, quantity: 1 }], fulfilment: 'pickup' })
    ).body as OrderDTO;

    const open = await get('/v1/provider/orders', shop.session.accessToken);
    expect(open.body[0].customer.phone).toBe('+256772601000');

    await post(`/v1/orders/${order.id}/cancel`, driver.accessToken, { reason: 'Found it elsewhere' });
    const closed = await get('/v1/provider/orders?scope=history', shop.session.accessToken);
    expect(closed.body[0].customer.phone).toBe('+256772•••000');
  });

  it('keeps the partner API to people who run a business', async () => {
    const driver = await signIn(t, '0772601100');
    expect((await get('/v1/provider/offers', driver.accessToken)).status).toBe(404);
    expect((await get('/v1/provider/jobs', driver.accessToken)).status).toBe(404);
    expect((await get('/v1/admin/providers', driver.accessToken)).status).toBe(403);
  });
});

describe('rate limits', () => {
  let limited: TestApp;

  // A fresh app per test, so each starts with empty counters.
  beforeEach(async () => {
    limited = await createTestApp({ RATE_LIMIT_ENABLED: 'true' });
  });
  afterEach(() => limited.close());

  it('counts writes per account, so people on one network do not block each other', async () => {
    const busy = await signIn(limited, '0772601200');
    const quiet = await signIn(limited, '0772601201');

    const patch = (token: string) =>
      call(limited.app, { method: 'PATCH', url: '/v1/me', token, payload: { fullName: 'Same Name' } });

    let status = 0;
    for (let i = 0; i < 61 && status !== 429; i++) status = (await patch(busy.accessToken)).status;
    expect(status).toBe(429);
    expect((await patch(quiet.accessToken)).status).toBe(200);
    // Reading is counted separately from writing.
    expect((await call(limited.app, { method: 'GET', url: '/v1/me', token: busy.accessToken })).status).toBe(200);
  });

  it('ignores X-Forwarded-For from clients it does not trust', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      const res = await call(limited.app, {
        method: 'POST',
        url: '/v1/auth/otp/request',
        headers: { 'x-forwarded-for': `203.0.113.${i}` },
        payload: { phone: `07726013${String(i).padStart(2, '0')}` },
      });
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 200)).toBe(true);
    expect(statuses[10]).toBe(429);
  });
});
