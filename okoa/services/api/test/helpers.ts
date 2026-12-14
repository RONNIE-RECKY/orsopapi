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
import type { GatewayOutcome, PaymentGateway, PaymentRequest, PendingPayment } from '../src/modules/payments/gateway';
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

/** A gateway whose payments stay pending until a test decides how they end. */
export class ScriptedGateway implements PaymentGateway {
  readonly name = 'scripted';
  readonly requests: PaymentRequest[] = [];
  private readonly outcomes = new Map<string, GatewayOutcome>();
  private count = 0;

  async requestToPay(request: PaymentRequest) {
    this.requests.push(request);
    return { externalRef: `ext_${++this.count}`, outcome: { status: 'pending' } as const };
  }

  async check(payment: PendingPayment) {
    return this.outcomes.get(payment.externalRef) ?? { status: 'pending' };
  }

  /** Decides every payment asked for so far that is still undecided. */
  settleAll(outcome: GatewayOutcome) {
    for (let i = 1; i <= this.count; i++) {
      if (!this.outcomes.has(`ext_${i}`)) this.outcomes.set(`ext_${i}`, outcome);
    }
  }
}

export async function createTestApp(
  env: Record<string, string> = {},
  opts: { paymentGateway?: PaymentGateway } = {},
): Promise<TestApp> {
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
    paymentGateway: opts.paymentGateway,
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
    truncate table audit_logs, mobile_payments, billing_payments, billing_charges, orders, catalog_items, ratings,
      request_events, request_offers, service_requests, provider_documents, providers, push_tokens,
      vehicles, sessions, otp_codes, login_failures, staff, users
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
  const res = await staffLogin(t, email, password);
  return res.body.accessToken as string;
}

export const CONSOLE_HEADERS = { 'x-okoa-console': '1' };

export function staffLogin(t: TestApp, email: string, password: string) {
  return call(t.app, {
    method: 'POST',
    url: '/v1/admin/auth/login',
    headers: CONSOLE_HEADERS,
    payload: { email, password },
  });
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
    offersMobileService?: boolean;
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
      offersMobileService: opts.offersMobileService ?? true,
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
