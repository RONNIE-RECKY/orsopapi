import {
  ACTIVE_REQUEST_STATUSES,
  ASSIGNED_REQUEST_STATUSES,
  canCustomerCancel,
  canProviderAdvance,
  canProviderCancel,
  feeableAmount,
  JOB_TYPE_CONFIG,
  maskPhone,
  priceGuide,
  quoteJob,
  serviceFee,
  typicalQuote,
  type CreateRequestInput,
  type EstimateRequestInput,
  type LocationPing,
  type OfferDTO,
  type PriceGuide,
  type Quote,
  type RequestStatus,
  type ServiceRequestDTO,
} from '@okoa/shared';
import { and, asc, desc, eq, inArray, notInArray, sql } from 'drizzle-orm';
import type { AppContext } from '../../context';
import {
  providers,
  ratings,
  requestEvents,
  requestOffers,
  serviceRequests,
  users,
  type ServiceRequest,
} from '../../db/schema';
import { requestCode } from '../../lib/crypto';
import { AppError, conflict, notFound } from '../../lib/errors';
import { isUniqueViolation } from '../../lib/pg';
import type { BillingService } from '../billing/service';
import { photoUrl, toProviderSummary } from '../providers/mappers';
import { Dispatcher } from './dispatcher';
import { quoteContext, resolveJob } from './pricing';

type Viewer = 'customer' | 'provider' | 'admin';

const STATUS_TIMESTAMP: Partial<Record<RequestStatus, keyof ServiceRequest>> = {
  arrived: 'arrivedAt',
  in_progress: 'startedAt',
  completed: 'completedAt',
};

export class RequestService {
  readonly dispatcher: Dispatcher;

  constructor(
    private readonly ctx: AppContext,
    private readonly billing: BillingService,
  ) {
    this.dispatcher = new Dispatcher(ctx, {
      publish: (id) => this.publish(id),
      offerDTO: (request, offer) => this.offerDTO(request, offer),
    });
  }

  /* ---------- Shared ---------- */

  private async load(id: string) {
    const request = await this.ctx.db.query.serviceRequests.findFirst({ where: eq(serviceRequests.id, id) });
    if (!request) throw notFound('Request');
    return request;
  }

  async toDTO(r: ServiceRequest, viewer: Viewer, opts: { events?: boolean } = {}): Promise<ServiceRequestDTO> {
    const { db, storage } = this.ctx;
    const withEvents = opts.events ?? true;

    const [provider, customer, events, rating] = await Promise.all([
      r.providerId ? db.query.providers.findFirst({ where: eq(providers.id, r.providerId) }) : null,
      viewer === 'customer' ? null : db.query.users.findFirst({ where: eq(users.id, r.customerId) }),
      withEvents
        ? db.select().from(requestEvents).where(eq(requestEvents.requestId, r.id)).orderBy(asc(requestEvents.createdAt))
        : [],
      r.status === 'completed' ? db.query.ratings.findFirst({ where: eq(ratings.requestId, r.id) }) : null,
    ]);

    const assigned = ASSIGNED_REQUEST_STATUSES.includes(r.status);

    return {
      id: r.id,
      code: r.code,
      service: r.service,
      issue: r.issue,
      job: r.job,
      pricingMode: r.pricingMode,
      status: r.status,
      notes: r.notes,
      vehicle: r.vehicle ?? null,
      pickup: { location: r.pickup, address: r.pickupAddress },
      dropoff: r.dropoff ? { location: r.dropoff, address: r.dropoffAddress } : null,
      fuel: r.fuel ?? null,
      estimate: r.estimate ?? null,
      quote: r.quote ?? null,
      finalAmount: r.finalAmount,
      serviceFee: viewer === 'customer' ? null : r.serviceFee,
      currency: r.currency,
      createdAt: r.createdAt.toISOString(),
      acceptedAt: r.acceptedAt?.toISOString() ?? null,
      completedAt: r.completedAt?.toISOString() ?? null,
      cancelledAt: r.cancelledAt?.toISOString() ?? null,
      cancelReason: r.cancelReason,
      provider: provider
        ? {
            ...toProviderSummary(provider, await photoUrl(storage, provider)),
            location: assigned ? provider.liveLocation : null,
          }
        : null,
      customer: customer
        ? {
            name: customer.fullName,
            phone: assigned || viewer === 'admin' ? customer.phone : maskPhone(customer.phone),
            location: assigned ? (r.customerLocation ?? r.pickup) : null,
          }
        : null,
      events: events.map((e) => ({ status: e.status, at: e.createdAt.toISOString(), note: e.note })),
      rating: rating ? { score: rating.score, comment: rating.comment } : null,
    };
  }

  offerDTO(
    r: ServiceRequest,
    offer: { id: string; distanceM: number; expiresAt: Date; quote: Quote | null },
  ): OfferDTO {
    return {
      id: offer.id,
      status: 'pending',
      distanceM: offer.distanceM,
      expiresAt: offer.expiresAt.toISOString(),
      quote: offer.quote ?? typicalQuote(r.job, this.contextOf(r)),
      request: {
        id: r.id,
        code: r.code,
        service: r.service,
        issue: r.issue,
        job: r.job,
        pricingMode: r.pricingMode,
        notes: r.notes,
        vehicle: r.vehicle ?? null,
        pickup: { location: r.pickup, address: r.pickupAddress },
        dropoff: r.dropoff ? { location: r.dropoff, address: r.dropoffAddress } : null,
        fuel: r.fuel ?? null,
      },
    };
  }

  private contextOf(r: ServiceRequest) {
    return quoteContext({ service: r.service, pickup: r.pickup, dropoff: r.dropoff, fuel: r.fuel ?? null });
  }

  async publish(requestId: string) {
    const r = await this.load(requestId);
    const { realtime } = this.ctx;
    realtime.toUser(r.customerId, 'request:updated', await this.toDTO(r, 'customer'));
    if (r.providerId) realtime.toProvider(r.providerId, 'request:updated', await this.toDTO(r, 'provider'));
  }

  private async addEvent(requestId: string, status: RequestStatus, actor: string, note: string | null = null) {
    await this.ctx.db.insert(requestEvents).values({ requestId, status, actor, note });
  }

  /* ---------- Customer ---------- */

  /**
   * The price range for a job before anyone accepts it, drawn from the prices
   * nearby providers have set for themselves.
   */
  async estimate(input: EstimateRequestInput): Promise<PriceGuide> {
    const issue = input.service === 'fuel' ? null : (input.issue ?? null);
    const job = resolveJob(input.service, issue, input.job);
    const fuel = input.service === 'fuel' ? (input.fuel ?? null) : null;
    const context = quoteContext({
      service: input.service,
      pickup: input.pickup,
      dropoff: input.dropoff ?? null,
      fuel,
    });

    const nearby = await this.dispatcher.pricedNearby(job, issue, input.pickup, fuel);
    const quotes = nearby
      .map((p) => quoteJob(job, p.rates, p.fuelPrices, context, this.ctx.config.billing.currency))
      .filter((q): q is Quote => q !== null);
    return priceGuide(job, quotes, context);
  }

  async create(customerId: string, input: CreateRequestInput) {
    const { db } = this.ctx;
    const issue = input.service === 'fuel' ? null : (input.issue ?? null);
    const job = resolveJob(input.service, issue, input.service === 'mechanic' ? input.job : null);

    const estimate = await this.estimate({
      service: input.service,
      issue,
      job,
      pickup: input.pickup.location,
      dropoff: input.service === 'tow' ? input.dropoff.location : null,
      fuel: input.service === 'fuel' ? input.fuel : null,
    });

    let created: ServiceRequest | undefined;
    for (let attempt = 0; attempt < 3 && !created; attempt++) {
      try {
        created = await db.transaction(async (tx) => {
          const [row] = await tx
            .insert(serviceRequests)
            .values({
              code: requestCode(),
              customerId,
              service: input.service,
              issue,
              job,
              pricingMode: JOB_TYPE_CONFIG[job].pricing,
              notes: input.notes ?? null,
              vehicle: input.vehicle ? { ...input.vehicle, color: input.vehicle.color ?? null } : null,
              pickup: input.pickup.location,
              pickupAddress: input.pickup.address ?? null,
              dropoff: input.service === 'tow' ? input.dropoff.location : null,
              dropoffAddress: input.service === 'tow' ? (input.dropoff.address ?? null) : null,
              fuel: input.service === 'fuel' ? input.fuel : null,
              estimate,
              currency: estimate.currency,
            })
            .returning();
          await tx.insert(requestEvents).values({ requestId: row!.id, status: 'searching', actor: 'customer' });
          return row;
        });
      } catch (err) {
        if (isUniqueViolation(err, 'service_requests_one_open_per_customer_idx')) {
          throw conflict('active_request_exists', 'You already have an open request. Cancel it to start a new one.');
        }
        if (!isUniqueViolation(err, 'service_requests_code_unique')) throw err;
      }
    }
    if (!created) throw new Error('Could not allocate a request code');

    await this.dispatcher.dispatch(created.id);
    return this.toDTO(await this.load(created.id), 'customer');
  }

  async getForCustomer(customerId: string, id: string) {
    const r = await this.load(id);
    if (r.customerId !== customerId) throw notFound('Request');
    return this.toDTO(r, 'customer');
  }

  async listForCustomer(customerId: string, scope: 'active' | 'history') {
    const rows = await this.ctx.db
      .select()
      .from(serviceRequests)
      .where(
        and(
          eq(serviceRequests.customerId, customerId),
          scope === 'active'
            ? inArray(serviceRequests.status, ACTIVE_REQUEST_STATUSES)
            : notInArray(serviceRequests.status, ACTIVE_REQUEST_STATUSES),
        ),
      )
      .orderBy(desc(serviceRequests.createdAt))
      .limit(50);
    return Promise.all(rows.map((r) => this.toDTO(r, 'customer', { events: false })));
  }

  async cancelByCustomer(customerId: string, id: string, reason: string | null) {
    const r = await this.load(id);
    if (r.customerId !== customerId) throw notFound('Request');
    if (!canCustomerCancel(r.status)) {
      throw conflict('cannot_cancel', 'This request can no longer be cancelled from the app. Call your provider.');
    }

    const [updated] = await this.ctx.db
      .update(serviceRequests)
      .set({ status: 'cancelled', cancelledAt: new Date(), cancelledBy: 'customer', cancelReason: reason })
      .where(and(eq(serviceRequests.id, id), inArray(serviceRequests.status, ['searching', 'accepted', 'en_route'])))
      .returning();
    if (!updated) throw conflict('cannot_cancel', 'This request has already moved on');

    await this.addEvent(id, 'cancelled', 'customer', reason);
    await this.dispatcher.closePendingOffers(id, 'cancelled');
    await this.publish(id);

    if (updated.providerId) {
      const provider = await this.ctx.db.query.providers.findFirst({ where: eq(providers.id, updated.providerId) });
      if (provider) {
        await this.ctx.push.notifyUsers([provider.ownerId], {
          title: 'Job cancelled',
          body: `The customer cancelled ${updated.code}.`,
          data: { type: 'job', requestId: id },
          channelId: 'jobs',
        });
      }
    }
    return this.toDTO(updated, 'customer');
  }

  async rate(customerId: string, id: string, score: number, comment: string | null) {
    const r = await this.load(id);
    if (r.customerId !== customerId) throw notFound('Request');
    if (r.status !== 'completed' || !r.providerId)
      throw conflict('not_completed', 'You can rate a job once it is completed');
    const providerId = r.providerId;

    try {
      await this.ctx.db.transaction(async (tx) => {
        await tx.insert(ratings).values({ requestId: id, providerId, customerId, score, comment });
        await tx
          .update(providers)
          .set({
            ratingAvg: sql`round(((${providers.ratingAvg} * ${providers.ratingCount}) + ${score}) / (${providers.ratingCount} + 1), 2)`,
            ratingCount: sql`${providers.ratingCount} + 1`,
          })
          .where(eq(providers.id, providerId));
      });
    } catch (err) {
      if (isUniqueViolation(err, 'ratings_request_idx'))
        throw conflict('already_rated', 'You have already rated this job');
      throw err;
    }
    return this.toDTO(r, 'customer');
  }

  async recordCustomerLocation(customerId: string, ping: LocationPing) {
    const [active] = await this.ctx.db
      .update(serviceRequests)
      .set({ customerLocation: { lat: ping.lat, lng: ping.lng } })
      .where(
        and(eq(serviceRequests.customerId, customerId), inArray(serviceRequests.status, ASSIGNED_REQUEST_STATUSES)),
      )
      .returning({ id: serviceRequests.id });
    if (!active) return;
    this.ctx.realtime.toRequest(active.id, 'request:location', {
      requestId: active.id,
      role: 'customer',
      lat: ping.lat,
      lng: ping.lng,
      heading: ping.heading ?? null,
      speed: ping.speed ?? null,
      at: new Date().toISOString(),
    });
  }

  async isParticipant(requestId: string, userId: string, providerId: string | null) {
    const r = await this.ctx.db.query.serviceRequests.findFirst({
      where: eq(serviceRequests.id, requestId),
      columns: { customerId: true, providerId: true },
    });
    return Boolean(r && (r.customerId === userId || (providerId && r.providerId === providerId)));
  }

  /* ---------- Provider ---------- */

  async pendingOffers(providerId: string): Promise<OfferDTO[]> {
    const rows = await this.ctx.db
      .select({ offer: requestOffers, request: serviceRequests })
      .from(requestOffers)
      .innerJoin(serviceRequests, eq(serviceRequests.id, requestOffers.requestId))
      .where(
        and(
          eq(requestOffers.providerId, providerId),
          eq(requestOffers.status, 'pending'),
          sql`${requestOffers.expiresAt} > now()`,
          eq(serviceRequests.status, 'searching'),
        ),
      )
      .orderBy(asc(requestOffers.expiresAt));
    return rows.map(({ offer, request }) => this.offerDTO(request, offer));
  }

  async acceptOffer(providerId: string, offerId: string) {
    const { db } = this.ctx;
    const offer = await db.query.requestOffers.findFirst({
      where: and(eq(requestOffers.id, offerId), eq(requestOffers.providerId, providerId)),
    });
    if (!offer) throw notFound('Offer');
    if (offer.status !== 'pending' || offer.expiresAt < new Date()) {
      throw conflict('offer_unavailable', 'This job is no longer available');
    }

    const quote = offer.quote ?? (await this.currentQuote(providerId, offer.requestId));

    let accepted: ServiceRequest | undefined;
    try {
      accepted = await db.transaction(async (tx) => {
        const [request] = await tx
          .update(serviceRequests)
          // The provider's price is locked in the moment they accept.
          .set({ status: 'accepted', providerId, acceptedAt: new Date(), quote })
          .where(and(eq(serviceRequests.id, offer.requestId), eq(serviceRequests.status, 'searching')))
          .returning();
        if (!request) return undefined;

        await tx
          .update(requestOffers)
          .set({ status: 'accepted', respondedAt: new Date() })
          .where(eq(requestOffers.id, offerId));
        await tx
          .update(providers)
          .set({ offersAccepted: sql`${providers.offersAccepted} + 1` })
          .where(eq(providers.id, providerId));
        await tx.insert(requestEvents).values({ requestId: request.id, status: 'accepted', actor: 'provider' });
        return request;
      });
    } catch (err) {
      if (isUniqueViolation(err, 'service_requests_one_job_per_provider_idx')) {
        throw conflict('provider_busy', 'Finish your current job before accepting another');
      }
      throw err;
    }

    if (!accepted) {
      await db.update(requestOffers).set({ status: 'withdrawn' }).where(eq(requestOffers.id, offerId));
      throw conflict('request_taken', 'Another provider accepted this job first');
    }

    await this.dispatcher.closePendingOffers(accepted.id, 'taken', offerId);
    await this.withdrawOtherOffers(providerId);
    await this.publish(accepted.id);

    const provider = await db.query.providers.findFirst({ where: eq(providers.id, providerId) });
    await this.ctx.push.notifyUsers([accepted.customerId], {
      title: 'Help is on the way',
      body: `${provider?.businessName ?? 'A provider'} accepted your request.`,
      data: { type: 'request', requestId: accepted.id },
    });
    return this.toDTO(accepted, 'provider');
  }

  /** Offers made before prices were stored on them are priced from the provider's current rates. */
  private async currentQuote(providerId: string, requestId: string): Promise<Quote> {
    const [request, provider] = await Promise.all([
      this.load(requestId),
      this.ctx.db.query.providers.findFirst({ where: eq(providers.id, providerId) }),
    ]);
    const context = this.contextOf(request);
    return (
      quoteJob(request.job, provider?.rates ?? null, provider?.fuelPrices ?? null, context, request.currency) ??
      typicalQuote(request.job, context)
    );
  }

  /** A provider committed to one job should stop seeing other offers. */
  private async withdrawOtherOffers(providerId: string) {
    const withdrawn = await this.ctx.db
      .update(requestOffers)
      .set({ status: 'withdrawn' })
      .where(and(eq(requestOffers.providerId, providerId), eq(requestOffers.status, 'pending')))
      .returning({ id: requestOffers.id, requestId: requestOffers.requestId });
    for (const o of withdrawn) {
      this.ctx.realtime.toProvider(providerId, 'offer:closed', {
        offerId: o.id,
        requestId: o.requestId,
        reason: 'cancelled',
      });
    }
  }

  async declineOffer(providerId: string, offerId: string) {
    const [offer] = await this.ctx.db
      .update(requestOffers)
      .set({ status: 'declined', respondedAt: new Date() })
      .where(
        and(
          eq(requestOffers.id, offerId),
          eq(requestOffers.providerId, providerId),
          eq(requestOffers.status, 'pending'),
        ),
      )
      .returning();
    if (!offer) throw notFound('Offer');
    // Move straight on to the next candidate rather than waiting for the sweep.
    await this.dispatcher.dispatch(offer.requestId);
  }

  async listForProvider(providerId: string, scope: 'active' | 'history') {
    const rows = await this.ctx.db
      .select()
      .from(serviceRequests)
      .where(
        and(
          eq(serviceRequests.providerId, providerId),
          scope === 'active'
            ? inArray(serviceRequests.status, ASSIGNED_REQUEST_STATUSES)
            : notInArray(serviceRequests.status, ASSIGNED_REQUEST_STATUSES),
        ),
      )
      .orderBy(desc(serviceRequests.createdAt))
      .limit(50);
    return Promise.all(rows.map((r) => this.toDTO(r, 'provider', { events: false })));
  }

  async getForProvider(providerId: string, id: string) {
    const r = await this.load(id);
    if (r.providerId !== providerId) throw notFound('Job');
    return this.toDTO(r, 'provider');
  }

  async advance(providerId: string, id: string, to: RequestStatus, finalAmount?: number) {
    const r = await this.load(id);
    if (r.providerId !== providerId) throw notFound('Job');
    if (!canProviderAdvance(r.status, to)) {
      throw new AppError(
        409,
        'invalid_transition',
        `A job that is ${r.status.replace('_', ' ')} cannot move to ${to.replace('_', ' ')}`,
      );
    }

    const patch: Partial<typeof serviceRequests.$inferInsert> = { status: to };
    const stamp = STATUS_TIMESTAMP[to];
    if (stamp) Object.assign(patch, { [stamp]: new Date() });

    let fee = 0;
    if (to === 'completed') {
      const amount = this.amountCharged(r, finalAmount);
      fee = amount === null ? 0 : serviceFee(feeableAmount(amount, r.quote), this.ctx.config.billing.serviceFeePercent);
      patch.finalAmount = amount;
      patch.serviceFee = fee;
    }

    const [updated] = await this.ctx.db.transaction(async (tx) => {
      const rows = await tx
        .update(serviceRequests)
        .set(patch)
        .where(and(eq(serviceRequests.id, id), eq(serviceRequests.status, r.status)))
        .returning();
      if (rows.length === 0) return rows;
      await tx.insert(requestEvents).values({ requestId: id, status: to, actor: 'provider' });
      if (to === 'completed') {
        await tx
          .update(providers)
          .set({ jobsCompleted: sql`${providers.jobsCompleted} + 1` })
          .where(eq(providers.id, providerId));
        await this.billing.chargeServiceFee(tx, {
          providerId,
          requestId: id,
          amount: fee,
          description: `Service fee, ${JOB_TYPE_CONFIG[r.job].label.toLowerCase()}`,
        });
      }
      return rows;
    });
    if (!updated) throw conflict('stale_status', 'This job was updated elsewhere. Refresh and try again.');

    await this.publish(id);
    const messages: Partial<Record<RequestStatus, { title: string; body: string }>> = {
      en_route: { title: 'On the way', body: 'Your provider has started driving to you.' },
      arrived: { title: 'Your provider has arrived', body: 'Look out for them at your location.' },
      completed: { title: 'Job completed', body: 'Tell us how it went. Your rating helps other drivers.' },
    };
    const message = messages[to];
    if (message) {
      await this.ctx.push.notifyUsers([r.customerId], { ...message, data: { type: 'request', requestId: id } });
    }
    return this.toDTO(updated, 'provider');
  }

  /**
   * Fixed-price jobs are charged at the locked quote. Repairs are charged at
   * whatever the provider and customer agreed after diagnosis, which the
   * provider enters when completing the job.
   */
  private amountCharged(r: ServiceRequest, entered: number | undefined): number | null {
    if (r.quote?.mode === 'fixed') return r.quote.amount;
    if (entered !== undefined) return entered;
    if (r.quote)
      throw new AppError(422, 'amount_required', 'Enter the total the customer paid, including the call-out');
    return null;
  }

  /** A provider pulling out sends the request back to the pool instead of failing it. */
  async cancelByProvider(providerId: string, id: string, reason: string | null) {
    const r = await this.load(id);
    if (r.providerId !== providerId) throw notFound('Job');
    if (!canProviderCancel(r.status)) throw conflict('cannot_cancel', 'This job can no longer be cancelled');

    const [updated] = await this.ctx.db
      .update(serviceRequests)
      .set({ status: 'searching', providerId: null, acceptedAt: null, arrivedAt: null, quote: null })
      .where(and(eq(serviceRequests.id, id), eq(serviceRequests.providerId, providerId)))
      .returning();
    if (!updated) throw conflict('stale_status', 'This job was updated elsewhere');

    await this.ctx.db
      .update(requestOffers)
      .set({ status: 'cancelled' })
      .where(and(eq(requestOffers.requestId, id), eq(requestOffers.providerId, providerId)));
    await this.addEvent(id, 'searching', 'provider', reason ? `Provider cancelled: ${reason}` : 'Provider cancelled');

    this.ctx.realtime.toProvider(providerId, 'request:updated', await this.toDTO(updated, 'provider'));
    await this.publish(id);
    await this.ctx.push.notifyUsers([r.customerId], {
      title: 'Finding you someone else',
      body: 'Your provider could not make it. We are looking for the next nearest one.',
      data: { type: 'request', requestId: id },
    });
    await this.dispatcher.dispatch(id);
    return { ok: true };
  }
}
