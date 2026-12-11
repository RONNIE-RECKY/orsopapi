import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  PROVIDER_RATE_KEYS,
  TYPICAL_FUEL_PRICES,
  TYPICAL_RATES,
  type FuelPrices,
  type ProviderType,
  type RateCard,
  type SessionDTO,
} from '@okoa/shared';
import type { FastifyInstance, InjectOptions } from 'fastify';
import { sql } from 'drizzle-orm';
import { buildApp } from '../src/app';
import { loadConfig } from '../src/config';
import { createDatabase } from '../src/db/client';
import { providers, staff, users } from '../src/db/schema';
import { hashPassword } from '../src/lib/crypto';
import { NoopPushNotifier } from '../src/lib/push';
import type { SmsSender } from '../src/lib/sms';
import { LocalStorage } from '../src/lib/storage';
import { RealtimeHub } from '../src/realtime/hub';

export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://okoa:okoa@localhost:5432/okoa_test';

export class CapturingSms implements SmsSender {
  readonly messages: { to: string; message: string }[] = [];
  async send(to: string, message: string) {
    this.messages.push({ to, message });
  }
  lastCodeFor(phone: string) {
    const m = [...this.messages].reverse().find((x) => x.to === phone);
    return m?.message.match(/\d{6}/)?.[0];
  }
}

export interface TestApp {
  app: FastifyInstance;
  realtime: RealtimeHub;
  push: NoopPushNotifier;
  sms: CapturingSms;
  close(): Promise<void>;
}

export async function createTestApp(env: Record<string, string> = {}): Promise<TestApp> {
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: TEST_DATABASE_URL,
    JWT_SECRET: 'test-secret-that-is-long-enough-for-hs256-signing',
    OTP_PEPPER: 'test-pepper',
    PUBLIC_URL: 'http://localhost:4000',
    DISPATCH_BATCH_SIZE: '1',
    RATE_LIMIT_ENABLED: 'false',
    ...env,
  });
  const { db, pool } = createDatabase(TEST_DATABASE_URL);
  const dir = await mkdtemp(path.join(os.tmpdir(), 'okoa-uploads-'));
  const realtime = new RealtimeHub({ record: true });
  const push = new NoopPushNotifier();
  const sms = new CapturingSms();
  const app = await buildApp({
    config,
    db,
    realtime,
    push,
    sms,
    storage: new LocalStorage(dir, config.publicUrl, config.jwtSecret),
  });
  await app.ready();
  return {
    app,
    realtime,
    push,
    sms,
    async close() {
      await app.close();
      await pool.end();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

export async function resetDatabase(app: FastifyInstance) {
  await app.ctx.db.execute(sql`
    truncate table audit_logs, billing_payments, billing_charges, orders, catalog_items, ratings,
      request_events, request_offers, service_requests, provider_documents, providers, push_tokens,
      vehicles, sessions, otp_codes, staff, users
    restart identity cascade
  `);
}

export async function call<T = any>(app: FastifyInstance, opts: InjectOptions & { token?: string }) {
  const { token, ...rest } = opts;
  const res = await app.inject({
    ...rest,
    headers: { ...(rest.headers ?? {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
  });
  const body = res.body ? (JSON.parse(res.body) as T) : (undefined as T);
  return { status: res.statusCode, body };
}

export async function signIn(t: TestApp, phone: string, name = 'Test Driver'): Promise<SessionDTO> {
  const requested = await call(t.app, { method: 'POST', url: '/v1/auth/otp/request', payload: { phone } });
  if (requested.status !== 200) throw new Error(`otp request failed: ${JSON.stringify(requested.body)}`);
  const code = t.sms.lastCodeFor(requested.body.phone);
  const verified = await call<SessionDTO>(t.app, {
    method: 'POST',
    url: '/v1/auth/otp/verify',
    payload: { phone, code },
  });
  if (verified.status !== 200) throw new Error(`otp verify failed: ${JSON.stringify(verified.body)}`);
  await call(t.app, { method: 'PATCH', url: '/v1/me', token: verified.body.accessToken, payload: { fullName: name } });
  return verified.body;
}

export async function createStaff(t: TestApp, email = 'reviewer@example.com', password = 'correct horse battery') {
  await t.app.ctx.db
    .insert(staff)
    .values({ email, name: 'Rita Reviewer', role: 'reviewer', passwordHash: await hashPassword(password) });
  const res = await call(t.app, { method: 'POST', url: '/v1/admin/auth/login', payload: { email, password } });
  return res.body.accessToken as string;
}

/** Typical market prices for every rate this kind of business sets. */
export function typicalRatesFor(type: ProviderType): RateCard {
  return Object.fromEntries(PROVIDER_RATE_KEYS[type].map((k) => [k, TYPICAL_RATES[k]]));
}

/** An approved, online provider whose owner can sign in with `phone`. */
export async function seedProvider(
  t: TestApp,
  opts: {
    phone: string;
    type: ProviderType;
    lat: number;
    lng: number;
    online?: boolean;
    name?: string;
    rates?: RateCard;
    fuelPrices?: FuelPrices;
  },
) {
  const session = await signIn(t, opts.phone, opts.name ?? 'Provider Owner');
  const [provider] = await t.app.ctx.db
    .insert(providers)
    .values({
      ownerId: session.user.id,
      type: opts.type,
      status: 'approved',
      businessName: opts.name ?? `${opts.type} ${opts.phone.slice(-3)}`,
      ownerName: 'Provider Owner',
      contactPhone: opts.phone,
      location: { lat: opts.lat, lng: opts.lng },
      liveLocation: { lat: opts.lat, lng: opts.lng },
      isOnline: opts.online ?? true,
      lastSeenAt: new Date(),
      services: ['Diagnostics'],
      rates: opts.rates ?? typicalRatesFor(opts.type),
      fuelPrices: opts.fuelPrices ?? (opts.type === 'fuel_station' ? TYPICAL_FUEL_PRICES : null),
    })
    .returning();
  return { session, provider: provider! };
}

export async function userCount(app: FastifyInstance) {
  const rows = await app.ctx.db.select().from(users);
  return rows.length;
}

/** Points around central Kampala, roughly 1 km apart going north. */
export const KAMPALA = { lat: 0.3136, lng: 32.5811 };
export const north = (km: number) => ({ lat: KAMPALA.lat + km / 111, lng: KAMPALA.lng });
