import type { DocumentType, ProviderProfileDTO } from '@okoa/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { call, createStaff, createTestApp, KAMPALA, resetDatabase, signIn, type TestApp } from './helpers';

let t: TestApp;

beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());
beforeEach(() => resetDatabase(t.app));

async function upload(token: string, type: DocumentType) {
  const presign = await call(t.app, {
    method: 'POST',
    url: '/v1/provider/documents/presign',
    token,
    payload: { fileName: `${type}.jpg`, contentType: 'image/jpeg', sizeBytes: 4 },
  });
  expect(presign.status).toBe(200);

  const put = await t.app.inject({
    method: 'PUT',
    url: presign.body.uploadUrl.replace('http://localhost:4000', ''),
    headers: { 'content-type': 'image/jpeg' },
    payload: Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
  });
  expect(put.statusCode).toBe(200);

  const attached = await call<ProviderProfileDTO>(t.app, {
    method: 'POST',
    url: '/v1/provider/documents',
    token,
    payload: { type, fileKey: presign.body.key, fileName: `${type}.jpg`, mimeType: 'image/jpeg', sizeBytes: 4 },
  });
  expect(attached.status).toBe(200);
  return attached.body;
}

async function registerTowOperator() {
  const session = await signIn(t, '0701234567', 'Isaac Mugisha');
  const token = session.accessToken;

  const created = await call<ProviderProfileDTO>(t.app, {
    method: 'POST',
    url: '/v1/provider',
    token,
    payload: { type: 'tow_operator', businessName: 'Bypass Recovery', ownerName: 'Isaac Mugisha' },
  });
  expect(created.status).toBe(201);
  expect(created.body.status).toBe('draft');
  expect(created.body.canSubmit).toBe(false);

  await call(t.app, {
    method: 'PATCH',
    url: '/v1/provider',
    token,
    payload: { location: KAMPALA, address: 'Northern Bypass', contactPhone: '0701234567', services: ['Flatbed'] },
  });
  return { token, userId: session.user.id };
}

describe('provider onboarding', () => {
  it('cannot be submitted until every required document is uploaded', async () => {
    const { token } = await registerTowOperator();
    const early = await call(t.app, { method: 'POST', url: '/v1/provider/submit', token });
    expect(early.status).toBe(422);
    expect(early.body.error.details.missing).toContain('driving_permit');
  });

  it('refuses file keys that belong to another provider', async () => {
    const { token } = await registerTowOperator();
    const res = await call(t.app, {
      method: 'POST',
      url: '/v1/provider/documents',
      token,
      payload: {
        type: 'national_id',
        fileKey: 'providers/00000000-0000-0000-0000-000000000000/x.jpg',
        fileName: 'x.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 10,
      },
    });
    expect(res.status).toBe(400);
  });

  it('goes from registration to verified through the review console', async () => {
    const { token, userId } = await registerTowOperator();
    const required: DocumentType[] = [
      'national_id',
      'owner_photo',
      'driving_permit',
      'vehicle_logbook',
      'vehicle_insurance',
      'vehicle_photo',
    ];
    let profile!: ProviderProfileDTO;
    for (const type of required) profile = await upload(token, type);
    expect(profile.canSubmit).toBe(true);

    const submitted = await call<ProviderProfileDTO>(t.app, { method: 'POST', url: '/v1/provider/submit', token });
    expect(submitted.body.status).toBe('pending_review');

    // Locked while under review.
    const edit = await call(t.app, { method: 'PATCH', url: '/v1/provider', token, payload: { businessName: 'New' } });
    expect(edit.status).toBe(409);

    const staff = await createStaff(t);
    const queue = await call(t.app, {
      method: 'GET',
      url: '/v1/admin/providers?status=pending_review',
      token: staff,
    });
    expect(queue.body.total).toBe(1);
    const providerId = queue.body.items[0].id;
    expect(queue.body.items[0].documentsPending).toBe(required.length);

    // Approval is blocked while documents are unreviewed.
    const premature = await call(t.app, {
      method: 'POST',
      url: `/v1/admin/providers/${providerId}/decision`,
      token: staff,
      payload: { decision: 'approve' },
    });
    expect(premature.status).toBe(422);

    // Reject the insurance and send it back.
    let detail = (await call(t.app, { method: 'GET', url: `/v1/admin/providers/${providerId}`, token: staff })).body;
    const insurance = detail.documents.find((d: { type: string }) => d.type === 'vehicle_insurance');
    expect(insurance.url).toContain('/uploads/local?');

    const reject = await call(t.app, {
      method: 'POST',
      url: `/v1/admin/documents/${insurance.id}/review`,
      token: staff,
      payload: { decision: 'reject', reason: 'Insurance expired in March' },
    });
    expect(reject.status).toBe(200);
    await call(t.app, {
      method: 'POST',
      url: `/v1/admin/providers/${providerId}/decision`,
      token: staff,
      payload: { decision: 'request_changes', reason: 'Please upload current insurance' },
    });

    const mine = await call(t.app, { method: 'GET', url: '/v1/provider', token });
    expect(mine.body.provider.status).toBe('changes_requested');
    const req = mine.body.provider.requirements.find((r: { type: string }) => r.type === 'vehicle_insurance');
    expect(req).toMatchObject({ status: 'rejected', rejectionReason: 'Insurance expired in March' });
    expect(t.realtime.eventsFor(`user:${userId}`, 'provider:status')).toHaveLength(1);

    // Provider fixes it and resubmits.
    await upload(token, 'vehicle_insurance');
    const resubmitted = await call(t.app, { method: 'POST', url: '/v1/provider/submit', token });
    expect(resubmitted.body.status).toBe('pending_review');

    detail = (await call(t.app, { method: 'GET', url: `/v1/admin/providers/${providerId}`, token: staff })).body;
    for (const doc of detail.documents.filter((d: { status: string }) => d.status === 'pending')) {
      const r = await call(t.app, {
        method: 'POST',
        url: `/v1/admin/documents/${doc.id}/review`,
        token: staff,
        payload: { decision: 'approve' },
      });
      expect(r.status).toBe(200);
    }

    const approved = await call(t.app, {
      method: 'POST',
      url: `/v1/admin/providers/${providerId}/decision`,
      token: staff,
      payload: { decision: 'approve' },
    });
    expect(approved.status).toBe(200);
    expect(approved.body.status).toBe('approved');
    expect(approved.body.audit.map((a: { action: string }) => a.action)).toEqual(
      expect.arrayContaining([
        'provider.approve',
        'provider.request_changes',
        'provider.resubmitted',
        'provider.submitted',
      ]),
    );
    expect(approved.body.audit).toContainEqual(
      expect.objectContaining({
        action: 'document.rejected',
        documentType: 'vehicle_insurance',
        note: 'Insurance expired in March',
      }),
    );

    // Approval starts the free trial.
    expect(approved.body.trialEndsAt).not.toBeNull();
    expect(approved.body.billing).toMatchObject({ standing: 'trial', balance: 0 });

    // Verified providers go online once they have set their prices.
    const goOnline = () =>
      call(t.app, {
        method: 'POST',
        url: '/v1/provider/availability',
        token,
        payload: { online: true, location: KAMPALA },
      });
    const unpriced = await goOnline();
    expect(unpriced.status).toBe(409);
    expect(unpriced.body.error.code).toBe('no_prices');

    const priced = await call(t.app, {
      method: 'PATCH',
      url: '/v1/provider',
      token,
      payload: { rates: { towBase: 140_000, towPerKm: 4_500, diagnosis: 30_000 } },
    });
    expect(priced.status).toBe(200);
    // Rates that do not apply to a tow operator are dropped.
    expect(priced.body.rates).toEqual({ towBase: 140_000, towPerKm: 4_500 });
    expect(priced.body.pricedJobs).toEqual(['tow']);

    const online = await goOnline();
    expect(online.status).toBe(200);
    expect(online.body.isOnline).toBe(true);
  });

  it('does not let unverified providers go online', async () => {
    const { token } = await registerTowOperator();
    const res = await call(t.app, {
      method: 'POST',
      url: '/v1/provider/availability',
      token,
      payload: { online: true },
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('not_verified');
  });

  it('rejects tampered upload links', async () => {
    const { token } = await registerTowOperator();
    const presign = await call(t.app, {
      method: 'POST',
      url: '/v1/provider/documents/presign',
      token,
      payload: { fileName: 'id.pdf', contentType: 'application/pdf', sizeBytes: 4 },
    });
    const tampered = presign.body.uploadUrl.replace('http://localhost:4000', '').replace(/sig=[^&]+/, 'sig=deadbeef');
    const res = await t.app.inject({
      method: 'PUT',
      url: tampered,
      headers: { 'content-type': 'application/pdf' },
      payload: Buffer.from('%PDF'),
    });
    expect(res.statusCode).toBe(403);
  });
});
