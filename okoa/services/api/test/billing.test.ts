import type {
  AdminBillingOverviewDTO,
  AdminBillingRowDTO,
  BillingPayResultDTO,
  BillingSummaryDTO,
  LiveMapDTO,
  Paginated,
  ProviderProfileDTO,
  ServiceRequestDTO,
} from '@okoa/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { billingCharges, providers } from '../src/db/schema';
import {
  call,
  createStaff,
  createTestApp,
  KAMPALA,
  north,
  resetDatabase,
  seedProvider,
  signIn,
  type TestApp,
} from './helpers';

let t: TestApp;

beforeAll(async () => {
  t = await createTestApp({ BILLING_MONTHLY_FEE: '50000', BILLING_GRACE_DAYS: '14' });
});
afterAll(() => t.close());
beforeEach(() => resetDatabase(t.app));

const DAY = 86_400_000;

async function summary(token: string) {
  return (await call<BillingSummaryDTO>(t.app, { method: 'GET', url: '/v1/provider/billing', token })).body;
}

async function goOnline(token: string) {
  return call<ProviderProfileDTO>(t.app, {
    method: 'POST',
    url: '/v1/provider/availability',
    token,
    payload: { online: true, location: north(1) },
  });
}

describe('partner billing', () => {
  it('raises the subscription when the trial ends and catches up on missed months', async () => {
    const { session, provider } = await seedProvider(t, { phone: '0700000401', type: 'mechanic', ...north(1) });
    const start = new Date(Date.now() - 40 * DAY);
    await t.app.ctx.db
      .update(providers)
      .set({ trialEndsAt: start, billingRenewsAt: start })
      .where(eq(providers.id, provider.id));

    await t.app.services.billing.renewSubscriptions();
    await t.app.services.billing.renewSubscriptions(); // idempotent

    const s = await summary(session.accessToken);
    const subscriptions = s.charges.filter((c) => c.kind === 'subscription');
    expect(subscriptions).toHaveLength(2);
    expect(s.balance).toBe(100_000);
    expect(new Date(s.nextRenewalAt!).getTime()).toBeGreaterThan(Date.now());
  });

  it('takes an overdue partner offline until they pay', async () => {
    const { session, provider } = await seedProvider(t, { phone: '0700000411', type: 'mechanic', ...north(1) });
    await t.app.ctx.db.insert(billingCharges).values({
      providerId: provider.id,
      kind: 'subscription',
      amount: 50_000,
      description: 'Subscription',
      periodStart: new Date(Date.now() - 20 * DAY),
      createdAt: new Date(Date.now() - 20 * DAY),
    });

    await t.app.services.billing.sweep();
    let s = await summary(session.accessToken);
    expect(s.standing).toBe('overdue');

    const profile = (
      await call<{ provider: ProviderProfileDTO }>(t.app, {
        method: 'GET',
        url: '/v1/provider',
        token: session.accessToken,
      })
    ).body.provider;
    expect(profile).toMatchObject({ billingOverdue: true, isOnline: false });
    expect(t.push.sent.at(-1)?.message.title).toBe('Your Okoa balance is overdue');

    const blocked = await goOnline(session.accessToken);
    expect(blocked.status).toBe(409);
    expect(blocked.body).toMatchObject({ error: { code: 'billing_overdue' } });

    // Overdue partners are not sent jobs either.
    const driver = await signIn(t, '0772400100');
    const { body: request } = await call<ServiceRequestDTO>(t.app, {
      method: 'POST',
      url: '/v1/requests',
      token: driver.accessToken,
      payload: { service: 'mechanic', issue: 'overheating', pickup: { location: KAMPALA, address: null } },
    });
    expect(request.estimate?.sampleSize).toBe(0);

    // Paying from the app (sandbox driver) clears the block straight away.
    const paid = await call<BillingPayResultDTO>(t.app, {
      method: 'POST',
      url: '/v1/provider/billing/pay',
      token: session.accessToken,
      payload: { amount: 50_000, phone: '0700000411' },
    });
    expect(paid.status).toBe(200);
    expect(paid.body.payment).toMatchObject({ status: 'successful', amount: 50_000 });
    expect(paid.body.billing).toMatchObject({ balance: 0, standing: 'active' });
    expect(paid.body.billing.payments[0]).toMatchObject({ status: 'confirmed', method: 'mobile_money' });
    expect((await goOnline(session.accessToken)).status).toBe(200);
  });

  it('lets the finance team record and confirm payments', async () => {
    const staff = await createStaff(t);
    const { provider } = await seedProvider(t, { phone: '0700000421', type: 'tow_operator', ...north(1) });
    await t.app.ctx.db.insert(billingCharges).values({
      providerId: provider.id,
      kind: 'service_fee',
      amount: 18_000,
      description: 'Service fee, tow',
    });

    const accounts = await call<Paginated<AdminBillingRowDTO>>(t.app, {
      method: 'GET',
      url: '/v1/admin/billing/accounts?standing=due',
      token: staff,
    });
    expect(accounts.body.items).toHaveLength(1);
    expect(accounts.body.items[0]).toMatchObject({ providerId: provider.id, balance: 18_000, standing: 'due' });

    const recorded = await call<BillingSummaryDTO>(t.app, {
      method: 'POST',
      url: `/v1/admin/billing/providers/${provider.id}/payments`,
      token: staff,
      payload: { amount: 18_000, method: 'cash', reference: 'Receipt 0042' },
    });
    expect(recorded.status).toBe(200);
    expect(recorded.body.balance).toBe(0);

    const overview = await call<AdminBillingOverviewDTO>(t.app, {
      method: 'GET',
      url: '/v1/admin/billing/overview',
      token: staff,
    });
    expect(overview.body).toMatchObject({ outstanding: 0, collectedThisMonth: 18_000, feesThisMonth: 18_000 });

    // Reviewers cannot write off balances; only admins can.
    const credit = await call(t.app, {
      method: 'POST',
      url: `/v1/admin/billing/providers/${provider.id}/adjustments`,
      token: staff,
      payload: { amount: -5_000, description: 'Goodwill credit' },
    });
    expect(credit.status).toBe(403);
  });

  it('waits for finance to match manual mobile money payments', async () => {
    const manual = await createTestApp({ PAYMENTS_DRIVER: 'manual', PAYMENTS_MERCHANT_CODE: '123456' });
    try {
      await resetDatabase(manual.app);
      const staff = await createStaff(manual);
      const { session, provider } = await seedProvider(manual, { phone: '0700000431', type: 'mechanic', ...north(1) });
      await manual.app.ctx.db
        .insert(billingCharges)
        .values({ providerId: provider.id, kind: 'service_fee', amount: 9_000, description: 'Service fee' });

      const { body: pending } = await call<BillingPayResultDTO>(manual.app, {
        method: 'POST',
        url: '/v1/provider/billing/pay',
        token: session.accessToken,
        payload: { amount: 9_000, phone: '0700000431' },
      });
      expect(pending.payment).toBeNull();
      expect(pending.billing.balance).toBe(9_000);
      expect(pending.billing.instructions).toMatchObject({ mode: 'manual', merchantCode: '123456' });
      expect(pending.billing.payments[0]!.status).toBe('pending');

      const overview = await call<AdminBillingOverviewDTO>(manual.app, {
        method: 'GET',
        url: '/v1/admin/billing/overview',
        token: staff,
      });
      expect(overview.body.pendingPayments).toHaveLength(1);

      const confirmed = await call<BillingSummaryDTO>(manual.app, {
        method: 'POST',
        url: `/v1/admin/billing/payments/${pending.billing.payments[0]!.id}/decision`,
        token: staff,
        payload: { decision: 'confirm' },
      });
      expect(confirmed.body.balance).toBe(0);

      const again = await call(manual.app, {
        method: 'POST',
        url: `/v1/admin/billing/payments/${pending.billing.payments[0]!.id}/decision`,
        token: staff,
        payload: { decision: 'fail', note: 'Duplicate' },
      });
      expect(again.status).toBe(409);
    } finally {
      await manual.close();
    }
  });
});

describe('live map', () => {
  it('shows online partners and open requests to staff only', async () => {
    const staff = await createStaff(t);
    const mech = await seedProvider(t, { phone: '0700000501', type: 'mechanic', ...north(1) });
    await seedProvider(t, { phone: '0700000502', type: 'mechanic', ...north(2), online: false });
    const driver = await signIn(t, '0772500100');
    await call(t.app, {
      method: 'POST',
      url: '/v1/requests',
      token: driver.accessToken,
      payload: { service: 'mechanic', issue: 'overheating', pickup: { location: KAMPALA, address: 'Kampala Road' } },
    });

    const live = await call<LiveMapDTO>(t.app, { method: 'GET', url: '/v1/admin/live', token: staff });
    expect(live.status).toBe(200);
    expect(live.body.providers.map((p) => p.id)).toEqual([mech.provider.id]);
    expect(live.body.providers[0]).toMatchObject({ state: 'available', jobCode: null });
    expect(live.body.requests).toHaveLength(1);
    expect(live.body.requests[0]).toMatchObject({ status: 'searching', pickupAddress: 'Kampala Road' });

    const forbidden = await call(t.app, { method: 'GET', url: '/v1/admin/live', token: driver.accessToken });
    expect(forbidden.status).toBe(403);
  });
});
