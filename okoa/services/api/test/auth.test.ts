import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  call,
  CONSOLE_HEADERS,
  createStaff,
  createTestApp,
  resetDatabase,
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

describe('phone sign-in', () => {
  it('signs a new driver in with an SMS code', async () => {
    const res = await call(t.app, { method: 'POST', url: '/v1/auth/otp/request', payload: { phone: '0772 123456' } });
    expect(res.status).toBe(200);
    expect(res.body.phone).toBe('+256772123456');
    expect(res.body).not.toHaveProperty('devCode');

    const code = t.sms.lastCodeFor('+256772123456');
    const verified = await call(t.app, {
      method: 'POST',
      url: '/v1/auth/otp/verify',
      payload: { phone: '+256772123456', code },
    });
    expect(verified.status).toBe(200);
    expect(verified.body.isNewUser).toBe(true);
    expect(verified.body.user.phone).toBe('+256772123456');

    const me = await call(t.app, { method: 'GET', url: '/v1/me', token: verified.body.accessToken });
    expect(me.status).toBe(200);
    expect(me.body.id).toBe(verified.body.user.id);
  });

  it('rejects malformed numbers', async () => {
    const res = await call(t.app, { method: 'POST', url: '/v1/auth/otp/request', payload: { phone: '0772-12345' } });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('invalid_phone');
  });

  it('locks a code after repeated wrong guesses', async () => {
    await call(t.app, { method: 'POST', url: '/v1/auth/otp/request', payload: { phone: '0772000111' } });
    const code = t.sms.lastCodeFor('+256772000111')!;
    const wrong = code === '000000' ? '111111' : '000000';

    for (let i = 0; i < 5; i++) {
      const res = await call(t.app, {
        method: 'POST',
        url: '/v1/auth/otp/verify',
        payload: { phone: '0772000111', code: wrong },
      });
      expect(res.status).toBe(400);
    }
    const locked = await call(t.app, {
      method: 'POST',
      url: '/v1/auth/otp/verify',
      payload: { phone: '0772000111', code },
    });
    expect(locked.status).toBe(429);
  });

  it('throttles rapid resends', async () => {
    await call(t.app, { method: 'POST', url: '/v1/auth/otp/request', payload: { phone: '0772000222' } });
    const again = await call(t.app, { method: 'POST', url: '/v1/auth/otp/request', payload: { phone: '0772000222' } });
    expect(again.status).toBe(429);
  });
});

describe('refresh tokens', () => {
  it('rotates on use and revokes the family when an old token is replayed', async () => {
    const session = await signIn(t, '0772555000');

    const first = await call(t.app, {
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: { refreshToken: session.refreshToken },
    });
    expect(first.status).toBe(200);
    expect(first.body.refreshToken).not.toBe(session.refreshToken);

    const replay = await call(t.app, {
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: { refreshToken: session.refreshToken },
    });
    expect(replay.status).toBe(401);

    const afterReplay = await call(t.app, {
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: { refreshToken: first.body.refreshToken },
    });
    expect(afterReplay.status).toBe(401);
  });
});

describe('access control', () => {
  it('keeps driver tokens out of the admin API and vice versa', async () => {
    const driver = await signIn(t, '0772555111');
    const staffToken = await createStaff(t);

    expect((await call(t.app, { method: 'GET', url: '/v1/admin/stats', token: driver.accessToken })).status).toBe(403);
    expect((await call(t.app, { method: 'GET', url: '/v1/me', token: staffToken })).status).toBe(403);
    expect((await call(t.app, { method: 'GET', url: '/v1/admin/stats', token: staffToken })).status).toBe(200);
  });

  it('accepts only tokens signed for this API', async () => {
    const driver = await signIn(t, '0772555222');
    const claims = t.app.jwt.decode<{ iss: string; aud: string; kind: string; sid: string }>(driver.accessToken)!;
    expect(claims).toMatchObject({ iss: 'okoa-api', aud: 'okoa-apps', kind: 'user' });

    const payload = { sub: driver.user.id, kind: 'user' as const, sid: claims.sid };
    const forged = [
      t.app.jwt.sign(payload, { aud: 'another-service' }),
      t.app.jwt.sign(payload, { iss: 'someone-else' }),
      t.app.jwt.sign(payload, { expiresIn: -10 }),
      t.app.jwt.sign({ ...payload, sid: '00000000-0000-4000-8000-000000000000' }),
      `${driver.accessToken.slice(0, -4)}AAAA`,
    ];
    for (const token of forged) {
      const res = await call(t.app, { method: 'GET', url: '/v1/me', token });
      expect(res.status).toBe(401);
    }
  });

  it('rejects a wrong staff password', async () => {
    await createStaff(t, 'ops@example.com', 'the right password');
    const res = await staffLogin(t, 'ops@example.com', 'the wrong password');
    expect(res.status).toBe(401);
  });
});

describe('cors', () => {
  it('allows browsers to send every verb the API uses', async () => {
    const res = await t.app.inject({
      method: 'OPTIONS',
      url: '/v1/me',
      headers: { origin: 'http://localhost:5173', 'access-control-request-method': 'PATCH' },
    });
    expect(res.statusCode).toBe(204);
    expect(res.headers['access-control-allow-methods']).toContain('PATCH');
  });
});
