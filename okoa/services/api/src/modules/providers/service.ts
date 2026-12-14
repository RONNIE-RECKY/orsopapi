import { randomUUID } from 'node:crypto';
import {
  ASSIGNED_REQUEST_STATUSES,
  EDITABLE_PROVIDER_STATUSES,
  jobsPricedBy,
  SHOP_OPEN_ORDER_STATUSES,
  PROVIDER_TYPE_CONFIG,
  normalizePhone,
  type DocumentSubmitInput,
  type LocationPing,
  type PresignedUploadDTO,
  type ProviderCreateInput,
  type ProviderStatsDTO,
  type ProviderUpdateInput,
} from '@okoa/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { AppContext } from '../../context';
import { auditLogs, orders, providerDocuments, providers, serviceRequests, type Provider } from '../../db/schema';
import { AppError, badRequest, conflict, notFound } from '../../lib/errors';
import { canSubmit, ratesOf, requirementsFor, toProfileDTO } from './mappers';

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/heic': 'heic',
  'application/pdf': 'pdf',
};

/** Database writes for live location are throttled; sockets still get every ping. */
const LOCATION_WRITE_INTERVAL_MS = 10_000;

export class ProviderService {
  private readonly lastLocationWrite = new Map<string, number>();

  constructor(private readonly ctx: AppContext) {}

  findByOwner(userId: string) {
    return this.ctx.db.query.providers.findFirst({ where: eq(providers.ownerId, userId) });
  }

  async requireByOwner(userId: string): Promise<Provider> {
    const provider = await this.findByOwner(userId);
    if (!provider) throw notFound('Business profile');
    return provider;
  }

  private async documentsOf(providerId: string) {
    return this.ctx.db.select().from(providerDocuments).where(eq(providerDocuments.providerId, providerId));
  }

  async profile(provider: Provider) {
    return toProfileDTO(provider, await this.documentsOf(provider.id), this.ctx.storage);
  }

  async profileForOwner(userId: string) {
    const provider = await this.findByOwner(userId);
    return provider ? this.profile(provider) : null;
  }

  async create(userId: string, input: ProviderCreateInput) {
    if (await this.findByOwner(userId)) {
      throw conflict('provider_exists', 'You already have a business profile');
    }
    const [provider] = await this.ctx.db
      .insert(providers)
      .values({
        ownerId: userId,
        type: input.type,
        businessName: input.businessName,
        ownerName: input.ownerName,
        offersMobileService: input.type !== 'spare_parts' && input.type !== 'car_wash',
      })
      .returning();
    return this.profile(provider!);
  }

  async update(userId: string, input: ProviderUpdateInput) {
    const provider = await this.requireByOwner(userId);
    if (!EDITABLE_PROVIDER_STATUSES.includes(provider.status)) {
      throw conflict('profile_locked', 'Your profile is being reviewed and cannot be edited right now');
    }

    const { rates, ...fields } = input;
    const patch: Partial<typeof providers.$inferInsert> = { ...fields };
    if (rates) {
      // Merge so the app can send one price at a time; null clears a price.
      patch.rates = ratesOf({ type: provider.type, rates: { ...provider.rates, ...rates } as Provider['rates'] });
    }
    for (const field of ['contactPhone', 'whatsapp'] as const) {
      const value = input[field];
      if (value) {
        const normalized = normalizePhone(value);
        if (!normalized) throw new AppError(422, 'invalid_phone', 'Enter a valid phone number');
        patch[field] = normalized;
      }
    }
    if (input.services) patch.services = [...new Set(input.services)];
    if (provider.type !== 'fuel_station') {
      delete patch.fuelPrices;
      delete patch.fuelOutOfStock;
    }
    if (provider.type === 'tow_operator') patch.offersMobileService = true;

    const [updated] = await this.ctx.db.update(providers).set(patch).where(eq(providers.id, provider.id)).returning();
    return this.profile(updated!);
  }

  async presignDocumentUpload(
    userId: string,
    input: { fileName: string; contentType: string; sizeBytes: number },
  ): Promise<PresignedUploadDTO> {
    const provider = await this.requireByOwner(userId);
    const key = `providers/${provider.id}/${randomUUID()}.${EXTENSIONS[input.contentType] ?? 'bin'}`;
    const signed = await this.ctx.storage.presignPut(key, input.contentType, input.sizeBytes);
    return { key, uploadUrl: signed.url, method: 'PUT', headers: signed.headers, expiresIn: signed.expiresIn };
  }

  async addDocument(userId: string, input: DocumentSubmitInput) {
    const provider = await this.requireByOwner(userId);
    if (!EDITABLE_PROVIDER_STATUSES.includes(provider.status)) {
      throw conflict('profile_locked', 'Documents cannot be changed while your profile is under review');
    }
    if (!input.fileKey.startsWith(`providers/${provider.id}/`)) {
      throw badRequest('This file does not belong to your business profile');
    }
    if (!(await this.ctx.storage.exists(input.fileKey))) {
      throw badRequest('Upload the file before attaching it');
    }

    await this.ctx.db.transaction(async (tx) => {
      await tx
        .update(providerDocuments)
        .set({ status: 'superseded' })
        .where(
          and(
            eq(providerDocuments.providerId, provider.id),
            eq(providerDocuments.type, input.type),
            inArray(providerDocuments.status, ['pending', 'rejected', 'approved']),
          ),
        );
      await tx.insert(providerDocuments).values({ providerId: provider.id, ...input });
    });

    return this.profile(provider);
  }

  async submit(userId: string) {
    const provider = await this.requireByOwner(userId);
    const docs = await this.documentsOf(provider.id);
    const requirements = requirementsFor(provider, docs);

    if (!canSubmit(provider, requirements)) {
      const missing = requirements.filter((r) => r.required && (r.status === 'missing' || r.status === 'rejected'));
      if (provider.status !== 'draft' && provider.status !== 'changes_requested') {
        throw conflict('already_submitted', 'Your profile has already been submitted');
      }
      if (!provider.location) throw badRequest('Set your business location before submitting');
      throw new AppError(422, 'documents_incomplete', 'Upload all required documents before submitting', {
        missing: missing.map((m) => m.type),
      });
    }

    const [updated] = await this.ctx.db
      .update(providers)
      .set({ status: 'pending_review', submittedAt: new Date(), statusReason: null })
      .where(eq(providers.id, provider.id))
      .returning();
    await this.ctx.db.insert(auditLogs).values({
      action: provider.status === 'draft' ? 'provider.submitted' : 'provider.resubmitted',
      entityType: 'provider',
      entityId: provider.id,
    });
    return this.profile(updated!);
  }

  async setAvailability(userId: string, online: boolean, location?: { lat: number; lng: number }) {
    const provider = await this.requireByOwner(userId);
    if (online) {
      if (provider.status !== 'approved') {
        throw conflict('not_verified', 'Your business must be verified before you can go online');
      }
      if (!PROVIDER_TYPE_CONFIG[provider.type].dispatchable || !provider.offersMobileService) {
        throw conflict('not_dispatchable', 'Your business does not take on-the-road jobs');
      }
      if (jobsPricedBy(provider.type, ratesOf(provider), provider.fuelPrices ?? null).length === 0) {
        throw conflict('no_prices', 'Set your prices before going online so customers know what they will pay');
      }
      if (provider.billingOverdueSince) {
        throw conflict('billing_overdue', 'Your Okoa balance is overdue. Pay it to go online again.');
      }
    }
    const live = location ?? provider.liveLocation ?? provider.location;
    const [updated] = await this.ctx.db
      .update(providers)
      .set({ isOnline: online, lastSeenAt: new Date(), ...(live ? { liveLocation: live } : {}) })
      .where(eq(providers.id, provider.id))
      .returning();
    return this.profile(updated!);
  }

  /**
   * Called for every location ping from a provider's device. Relays it to the
   * customer of an active job and periodically persists it for dispatch.
   */
  async recordLiveLocation(providerId: string, ping: LocationPing) {
    const now = Date.now();
    const last = this.lastLocationWrite.get(providerId) ?? 0;
    if (now - last >= LOCATION_WRITE_INTERVAL_MS) {
      this.lastLocationWrite.set(providerId, now);
      await this.ctx.db
        .update(providers)
        .set({ liveLocation: { lat: ping.lat, lng: ping.lng }, lastSeenAt: new Date(now) })
        .where(eq(providers.id, providerId));
    }

    const [active] = await this.ctx.db
      .select({ id: serviceRequests.id })
      .from(serviceRequests)
      .where(
        and(eq(serviceRequests.providerId, providerId), inArray(serviceRequests.status, ASSIGNED_REQUEST_STATUSES)),
      )
      .limit(1);
    if (active) {
      this.ctx.realtime.toRequest(active.id, 'request:location', {
        requestId: active.id,
        role: 'provider',
        lat: ping.lat,
        lng: ping.lng,
        heading: ping.heading ?? null,
        speed: ping.speed ?? null,
        at: new Date(now).toISOString(),
      });
    }
  }

  async stats(userId: string): Promise<ProviderStatsDTO> {
    const provider = await this.requireByOwner(userId);
    const tz = 'Africa/Kampala';
    const startOf = (unit: 'day' | 'week') => sql`(date_trunc(${unit}, now() at time zone ${tz}) at time zone ${tz})`;

    const [row] = await this.ctx.db
      .select({
        earningsToday: sql<number>`coalesce(sum(${serviceRequests.finalAmount}) filter (where ${serviceRequests.completedAt} >= ${startOf('day')}), 0)::int`,
        earningsWeek: sql<number>`coalesce(sum(${serviceRequests.finalAmount}) filter (where ${serviceRequests.completedAt} >= ${startOf('week')}), 0)::int`,
        jobsToday: sql<number>`(count(*) filter (where ${serviceRequests.completedAt} >= ${startOf('day')}))::int`,
      })
      .from(serviceRequests)
      .where(and(eq(serviceRequests.providerId, provider.id), eq(serviceRequests.status, 'completed')));

    const [open] = await this.ctx.db
      .select({ n: sql<number>`count(*)::int` })
      .from(orders)
      .where(and(eq(orders.providerId, provider.id), inArray(orders.status, SHOP_OPEN_ORDER_STATUSES)));

    return {
      currency: this.ctx.config.billing.currency,
      earningsToday: row?.earningsToday ?? 0,
      earningsWeek: row?.earningsWeek ?? 0,
      jobsToday: row?.jobsToday ?? 0,
      openOrders: open?.n ?? 0,
      jobsCompleted: provider.jobsCompleted,
      ratingAvg: Number(provider.ratingAvg),
      ratingCount: provider.ratingCount,
      acceptanceRate: provider.offersReceived > 0 ? provider.offersAccepted / provider.offersReceived : null,
    };
  }
}
