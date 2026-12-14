import {
  ASSIGNED_REQUEST_STATUSES,
  providerTypesForJob,
  type NearbyAvailabilityDTO,
  quoteJob,
  type FuelOrder,
  type FuelPrices,
  type IssueType,
  type JobType,
  type LatLng,
  type OfferDTO,
  type Quote,
  type RateCard,
} from '@okoa/shared';
import { and, eq, gt, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import type { AppContext } from '../../context';
import { pointSql } from '../../db/geography';
import { providers, requestEvents, requestOffers, serviceRequests, type ServiceRequest } from '../../db/schema';
import { pricedFor, quoteContext } from './pricing';

export interface DispatchHooks {
  /** Pushes the latest request state to everyone involved. */
  publish(requestId: string): Promise<void>;
  offerDTO(
    request: ServiceRequest,
    offer: { id: string; distanceM: number; expiresAt: Date; quote: Quote | null },
  ): OfferDTO;
  /** A search ended without anyone taking the job. */
  expired(requestId: string): Promise<void>;
}

interface Candidate {
  id: string;
  ownerId: string;
  distanceM: number;
  location: LatLng | null;
  rates: RateCard;
  fuelPrices: FuelPrices | null;
}

/**
 * Offers a request to the nearest available providers in small batches. Each
 * batch has a short window to accept; when it lapses the next-nearest batch is
 * tried, widening the search radius once nearby candidates run out.
 *
 * All state lives in Postgres, so any API instance can run the sweep and a
 * restart does not lose in-flight searches.
 */
export class Dispatcher {
  private timer: NodeJS.Timeout | null = null;
  private sweeping = false;

  constructor(
    private readonly ctx: AppContext,
    private readonly hooks: DispatchHooks,
  ) {}

  start(intervalMs = 5_000) {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.sweep().catch((err) => this.ctx.log.error({ err }, 'dispatch sweep failed'));
    }, intervalMs);
    this.timer.unref();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /**
   * Verified businesses near a point that have priced the job, whether or not
   * they are online. Used for the price range a driver sees before dispatch.
   */
  async pricedNearby(job: JobType, issue: IssueType | null, origin: LatLng, fuel: FuelOrder | null, limit = 20) {
    const { config, db } = this.ctx;
    const point = pointSql(origin);
    const radiusKm = config.dispatch.radiiKm[config.dispatch.radiiKm.length - 1]!;
    return db
      .select({ rates: providers.rates, fuelPrices: providers.fuelPrices, location: providers.location })
      .from(providers)
      .where(
        and(
          eq(providers.status, 'approved'),
          inArray(providers.type, providerTypesForJob(job, issue)),
          isNull(providers.billingOverdueSince),
          isNotNull(providers.location),
          pricedFor(job, fuel),
          sql`ST_DWithin(${providers.location}, ${point}, ${radiusKm * 1000})`,
        ),
      )
      .orderBy(sql`${providers.location} <-> ${point}`)
      .limit(limit);
  }

  /** Filters shared by live dispatch and the "online near you" count. */
  private availableNow() {
    const staleAfter = new Date(Date.now() - this.ctx.config.dispatch.providerStaleSeconds * 1000);
    const assigned = sql.raw(ASSIGNED_REQUEST_STATUSES.map((s) => `'${s}'`).join(', '));
    return and(
      eq(providers.status, 'approved'),
      isNull(providers.billingOverdueSince),
      eq(providers.isOnline, true),
      eq(providers.offersMobileService, true),
      gt(providers.lastSeenAt, staleAfter),
      sql`not exists (select 1 from ${serviceRequests} r where r.provider_id = ${providers.id} and r.status in (${assigned}))`,
    );
  }

  /** How many providers could take a job here right now, and how close the nearest is. */
  async availability(
    job: JobType,
    issue: IssueType | null,
    origin: LatLng,
    fuel: FuelOrder | null,
  ): Promise<NearbyAvailabilityDTO> {
    const { config, db } = this.ctx;
    const point = pointSql(origin);
    const radiusKm = config.dispatch.radiiKm[config.dispatch.radiiKm.length - 1]!;
    const [row] = await db
      .select({
        online: sql<number>`count(*)::int`,
        nearestM: sql<number | null>`min(round(ST_Distance(${providers.liveLocation}, ${point})))::int`,
      })
      .from(providers)
      .where(
        and(
          this.availableNow(),
          inArray(providers.type, providerTypesForJob(job, issue)),
          pricedFor(job, fuel),
          sql`ST_DWithin(${providers.liveLocation}, ${point}, least(${radiusKm * 1000}, ${providers.serviceRadiusKm} * 1000))`,
        ),
      );
    return { online: row?.online ?? 0, nearestM: row?.online ? (row.nearestM ?? null) : null };
  }

  async findCandidates(request: ServiceRequest, radiusKm: number, limit: number): Promise<Candidate[]> {
    const { db } = this.ctx;
    const pickup = pointSql(request.pickup);
    const types = providerTypesForJob(request.job, request.issue);
    // A business the driver picked is measured from its premises; it is the only one asked.
    const target = request.targetProviderId;
    const measuredFrom = target ? providers.location : providers.liveLocation;

    return db
      .select({
        id: providers.id,
        ownerId: providers.ownerId,
        distanceM: sql<number>`round(ST_Distance(${measuredFrom}, ${pickup}))::int`,
        location: providers.location,
        rates: providers.rates,
        fuelPrices: providers.fuelPrices,
      })
      .from(providers)
      .where(
        and(
          this.availableNow(),
          inArray(providers.type, types),
          pricedFor(request.job, request.fuel ?? null),
          target
            ? eq(providers.id, target)
            : sql`ST_DWithin(${providers.liveLocation}, ${pickup}, least(${radiusKm * 1000}, ${providers.serviceRadiusKm} * 1000))`,
          sql`${providers.ownerId} <> ${request.customerId}`,
          // Providers who declined, let an offer lapse or pulled out are not asked again;
          // those whose offer was withdrawn because someone else took the job are.
          sql`not exists (select 1 from ${requestOffers} o where o.request_id = ${request.id} and o.provider_id = ${providers.id} and o.status <> 'withdrawn')`,
        ),
      )
      .orderBy(sql`${measuredFrom} <-> ${pickup}`)
      .limit(limit);
  }

  /** Returns true if offers went out (or are still pending), false if nobody is available. */
  async dispatch(requestId: string): Promise<boolean> {
    const { db, config, realtime, push } = this.ctx;
    const request = await db.query.serviceRequests.findFirst({ where: eq(serviceRequests.id, requestId) });
    if (!request || request.status !== 'searching') return false;

    const [pending] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(requestOffers)
      .where(
        and(
          eq(requestOffers.requestId, requestId),
          eq(requestOffers.status, 'pending'),
          sql`${requestOffers.expiresAt} > now()`,
        ),
      );
    if ((pending?.n ?? 0) > 0) return true;

    const { radiiKm, batchSize, offerTtlSeconds } = config.dispatch;
    if (request.targetProviderId) {
      // The driver chose this business. If it cannot or will not take the job, say so at once.
      const [target] = await this.findCandidates(request, 0, 1);
      if (!target) {
        await this.expire(request.id, 'The business you chose could not take the job', {
          title: 'Choose another station',
          body: 'The station you picked could not take your order. Pick another one nearby.',
        });
        return false;
      }
    }

    for (let round = request.dispatchRound; round < radiiKm.length; round++) {
      const candidates = await this.findCandidates(request, radiiKm[round]!, batchSize);
      if (candidates.length === 0) continue;

      const expiresAt = new Date(Date.now() + offerTtlSeconds * 1000);
      const contextFor = (c: Candidate) =>
        quoteContext(
          {
            service: request.service,
            pickup: request.pickup,
            dropoff: request.dropoff,
            fuel: request.fuel ?? null,
          },
          c.location,
        );
      const offers = await db.transaction(async (tx) => {
        await tx.update(serviceRequests).set({ dispatchRound: round }).where(eq(serviceRequests.id, request.id));
        await tx
          .update(providers)
          .set({ offersReceived: sql`${providers.offersReceived} + 1` })
          .where(
            inArray(
              providers.id,
              candidates.map((c) => c.id),
            ),
          );
        return tx
          .insert(requestOffers)
          .values(
            candidates.map((c) => ({
              requestId: request.id,
              providerId: c.id,
              distanceM: c.distanceM,
              // Each provider is offered the job at their own price.
              quote: quoteJob(request.job, c.rates, c.fuelPrices, contextFor(c), request.currency),
              round,
              expiresAt,
            })),
          )
          .onConflictDoUpdate({
            target: [requestOffers.requestId, requestOffers.providerId],
            set: {
              status: 'pending',
              distanceM: sql`excluded.distance_m`,
              quote: sql`excluded.quote`,
              round,
              expiresAt,
              respondedAt: null,
            },
          })
          .returning();
      });

      for (const offer of offers) {
        realtime.toProvider(offer.providerId, 'offer:new', this.hooks.offerDTO(request, offer));
      }
      await push.notifyUsers(
        candidates.filter((c) => offers.some((o) => o.providerId === c.id)).map((c) => c.ownerId),
        {
          title: 'New job nearby',
          body: 'A driver needs help close to you. Open the app to accept.',
          data: { type: 'offer', requestId: request.id },
          channelId: 'jobs',
        },
      );
      this.ctx.log.info({ requestId, round, offers: offers.length }, 'dispatch round sent');
      return true;
    }

    if (request.dispatchRound !== radiiKm.length - 1) {
      await db
        .update(serviceRequests)
        .set({ dispatchRound: radiiKm.length - 1 })
        .where(eq(serviceRequests.id, request.id));
    }
    return false;
  }

  async sweep() {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      await this.expireOffers();
      await this.expireStaleSearches();
      await this.redispatchIdle();
    } finally {
      this.sweeping = false;
    }
  }

  private async expireOffers() {
    const expired = await this.ctx.db
      .update(requestOffers)
      .set({ status: 'expired' })
      .where(and(eq(requestOffers.status, 'pending'), lt(requestOffers.expiresAt, new Date())))
      .returning({ id: requestOffers.id, providerId: requestOffers.providerId, requestId: requestOffers.requestId });

    for (const o of expired) {
      this.ctx.realtime.toProvider(o.providerId, 'offer:closed', {
        offerId: o.id,
        requestId: o.requestId,
        reason: 'expired',
      });
    }
  }

  /** Ends a search that is still running. Does nothing if someone accepted in the meantime. */
  async expire(requestId: string, note: string, message: { title: string; body: string }) {
    const { db, push } = this.ctx;
    const [r] = await db
      .update(serviceRequests)
      .set({ status: 'expired' })
      .where(and(eq(serviceRequests.id, requestId), eq(serviceRequests.status, 'searching')))
      .returning({ id: serviceRequests.id, customerId: serviceRequests.customerId });
    if (!r) return;

    await db.insert(requestEvents).values({ requestId: r.id, status: 'expired', actor: 'system', note });
    await this.closePendingOffers(r.id, 'cancelled');
    await this.hooks.expired(r.id);
    await this.hooks.publish(r.id);
    await push.notifyUsers([r.customerId], { ...message, data: { type: 'request', requestId: r.id } });
  }

  private async expireStaleSearches() {
    const { db, config } = this.ctx;
    const cutoff = new Date(Date.now() - config.dispatch.searchTimeoutMinutes * 60_000);
    const stale = await db
      .select({ id: serviceRequests.id })
      .from(serviceRequests)
      .where(and(eq(serviceRequests.status, 'searching'), lt(serviceRequests.createdAt, cutoff)));

    for (const r of stale) {
      await this.expire(r.id, 'No provider accepted in time', {
        title: 'No one available right now',
        body: 'We could not find a provider nearby. Try again or call one from the list of trusted places.',
      });
    }
  }

  private async redispatchIdle() {
    const idle = await this.ctx.db
      .select({ id: serviceRequests.id })
      .from(serviceRequests)
      .where(
        and(
          eq(serviceRequests.status, 'searching'),
          sql`not exists (select 1 from ${requestOffers} o where o.request_id = ${serviceRequests.id} and o.status = 'pending')`,
        ),
      )
      .limit(100);

    for (const r of idle) await this.dispatch(r.id);
  }

  async closePendingOffers(requestId: string, reason: 'taken' | 'cancelled', exceptOfferId?: string) {
    const closed = await this.ctx.db
      .update(requestOffers)
      .set({ status: 'withdrawn' })
      .where(
        and(
          eq(requestOffers.requestId, requestId),
          eq(requestOffers.status, 'pending'),
          exceptOfferId ? sql`${requestOffers.id} <> ${exceptOfferId}` : undefined,
        ),
      )
      .returning({ id: requestOffers.id, providerId: requestOffers.providerId });

    for (const o of closed) {
      this.ctx.realtime.toProvider(o.providerId, 'offer:closed', { offerId: o.id, requestId, reason });
    }
  }
}
