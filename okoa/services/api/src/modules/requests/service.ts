import {
  ACTIVE_REQUEST_STATUSES,
  ASSIGNED_REQUEST_STATUSES,
  billLines,
  canCustomerCancel,
  canProviderAdvance,
  canProviderCancel,
  chargedAtPairing,
  feeableAmount,
  formatMoney,
  JOB_TYPE_CONFIG,
  maskPhone,
  priceGuide,
  quoteJob,
  serviceFee,
  typicalQuote,
  type CreateRequestInput,
  type EstimateDTO,
  type EstimateRequestInput,
  type FuelStationsQuery,
  type LocationPing,
  type OfferDTO,
  type PayRequestInput,
  type PriceGuide,
  type Quote,
  type RequestStatus,
  type ServiceRequestDTO,
} from '@okoa/shared';
import { and, asc, desc, eq, inArray, isNull, notInArray, sql } from 'drizzle-orm';
import type { AppContext } from '../../context';
import {
  providers,
  ratings,
  requestEvents,
  requestOffers,
  serviceRequests,
  users,
  type MobilePayment,
  type ServiceRequest,
} from '../../db/schema';
import { requestCode } from '../../lib/crypto';
import { AppError, conflict, notFound } from '../../lib/errors';
import { isUniqueViolation } from '../../lib/pg';
import type { BillingService } from '../billing/service';
import type { PaymentService } from '../payments/service';
import { photoUrl, toProviderSummary } from '../providers/mappers';
import { Dispatcher } from './dispatcher';
import { fuelStationOptions } from './fuel';
import { quoteContext, resolveJob } from './pricing';

type Viewer = 'customer' | 'provider' | 'admin';

/** The stored part of an estimate: the price range, without who is online right now. */
const guideOf = (e: EstimateDTO): PriceGuide => ({
  job: e.job,
  mode: e.mode,
  currency: e.currency,
  low: e.low,
  high: e.high,
  sampleSize: e.sampleSize,
  lines: e.lines,
});

/** Steps in which the provider is with the driver and can bill them. */
const BILLABLE: RequestStatus[] = ['arrived', 'in_progress'];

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
    private readonly payments: PaymentService,
  ) {
    this.dispatcher = new Dispatcher(ctx, {
      publish: (id) => this.publish(id),
      offerDTO: (request, offer) => this.offerDTO(request, offer),
      expired: (id) => this.refundIfUnmatched(id),
    });

    payments.on('service_fee', {
      onSuccess: async (payment) => {
        if (payment.requestId) {
          await this.refundIfUnmatched(payment.requestId);
          await this.publish(payment.requestId);
        }
      },
      onFailure: async (payment) => {
        if (payment.requestId) await this.publish(payment.requestId);
      },
    });

    payments.on('job', {
      onSuccess: async (payment) => {
        if (payment.requestId) await this.onJobPaid(payment);
      },
      onFailure: async (payment) => {
        if (payment.requestId) await this.publish(payment.requestId);
      },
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

    const [provider, customer, events, rating, target, feePayment, jobPayment] = await Promise.all([
      r.providerId ? db.query.providers.findFirst({ where: eq(providers.id, r.providerId) }) : null,
      viewer === 'customer' ? null : db.query.users.findFirst({ where: eq(users.id, r.customerId) }),
      withEvents
        ? db.select().from(requestEvents).where(eq(requestEvents.requestId, r.id)).orderBy(asc(requestEvents.createdAt))
        : [],
      r.status === 'completed' ? db.query.ratings.findFirst({ where: eq(ratings.requestId, r.id) }) : null,
      r.targetProviderId && !r.providerId
        ? db.query.providers.findFirst({
            where: eq(providers.id, r.targetProviderId),
            columns: { id: true, businessName: true },
          })
        : null,
      r.customerFee && viewer !== 'provider' ? this.payments.latest({ requestId: r.id, purpose: 'service_fee' }) : null,
      r.billedAt ? this.payments.latest({ requestId: r.id, purpose: 'job' }) : null,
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
      requestedProvider: target ?? null,
      customerFee:
        r.customerFee && viewer !== 'provider'
          ? { amount: r.customerFee, payment: feePayment ? this.payments.dto(feePayment) : null }
          : null,
      bill:
        r.billedAt && r.amountDue !== null
          ? {
              amount: r.amountDue,
              lines: billLines(r.quote, r.amountDue),
              sentAt: r.billedAt.toISOString(),
              method: r.paymentMethod,
              paidAt: r.paidAt?.toISOString() ?? null,
              payment: jobPayment ? this.payments.dto(jobPayment) : null,
            }
          : null,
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
            name: customer.deletedAt ? 'Deleted account' : customer.fullName,
            phone: customer.deletedAt
              ? ''
              : assigned || viewer === 'admin'
                ? customer.phone
                : maskPhone(customer.phone),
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
      pairingFee: chargedAtPairing(r.job) ? this.ctx.config.billing.pairingFee : 0,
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
  async estimate(input: EstimateRequestInput): Promise<EstimateDTO> {
    const issue = input.service === 'fuel' ? null : (input.issue ?? null);
    const job = resolveJob(input.service, issue, input.job);
    const fuel = input.service === 'fuel' ? (input.fuel ?? null) : null;
    const request = { service: input.service, pickup: input.pickup, dropoff: input.dropoff ?? null, fuel };
    const context = quoteContext(request);

    const [priced, nearby] = await Promise.all([
      this.dispatcher.pricedNearby(job, issue, input.pickup, fuel),
      this.dispatcher.availability(job, issue, input.pickup, fuel),
    ]);
    // Fuel delivery depends on how far each station is from the driver.
    const quotes = priced
      .map((p) =>
        quoteJob(job, p.rates, p.fuelPrices, quoteContext(request, p.location), this.ctx.config.billing.currency),
      )
      .filter((q): q is Quote => q !== null);
    return { ...priceGuide(job, quotes, context), nearby, customerFee: this.customerFeeFor(job) };
  }

  private customerFeeFor(job: ServiceRequest['job']) {
    return chargedAtPairing(job) ? this.ctx.config.billing.customerServiceFee : 0;
  }

  /** Stations a driver can order fuel from, with the delivered price from each. */
  fuelStations(query: FuelStationsQuery) {
    return fuelStationOptions(this.ctx, query);
  }

  async create(customerId: string, input: CreateRequestInput) {
    const { db } = this.ctx;
    const issue = input.service === 'fuel' ? null : (input.issue ?? null);
    const job = resolveJob(input.service, issue, input.service === 'mechanic' ? input.job : null);

    let estimate: PriceGuide;
    let targetProviderId: string | null = null;
    if (input.service === 'fuel' && input.providerId) {
      // The driver picked a station: its delivered price is the price, if it can still take the order.
      const [station] = await fuelStationOptions(
        this.ctx,
        { lat: input.pickup.location.lat, lng: input.pickup.location.lng, ...input.fuel },
        input.providerId,
      );
      if (!station) throw notFound('Station');
      if (!station.available || !station.quote) {
        throw conflict(
          'station_unavailable',
          `${station.provider.businessName}: ${station.unavailableReason ?? 'Cannot take your order right now'}. Choose another station.`,
        );
      }
      estimate = priceGuide(job, [station.quote]);
      targetProviderId = station.provider.id;
    } else {
      estimate = guideOf(
        await this.estimate({
          service: input.service,
          issue,
          job,
          pickup: input.pickup.location,
          dropoff: input.service === 'tow' ? input.dropoff.location : null,
          fuel: input.service === 'fuel' ? input.fuel : null,
        }),
      );
    }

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
              targetProviderId,
              estimate,
              customerFee: this.customerFeeFor(job) || null,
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
    await this.refundIfUnmatched(id);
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

  /* ---------- Payments ---------- */

  /**
   * The driver's service fee for a breakdown is only kept once a provider is
   * with them. If the search ends with nobody attached, it goes back.
   */
  private async refundIfUnmatched(requestId: string) {
    const r = await this.load(requestId);
    const unmatched = r.status === 'expired' || (r.status === 'cancelled' && !r.providerId);
    if (!unmatched) return;
    const fee = await this.payments.latest({ requestId, purpose: 'service_fee' });
    if (fee) await this.payments.refund(fee, 'no provider was paired');
  }

  /** Charges the driver's service fee for a breakdown, unless it is paid or waiting for approval. */
  private async chargeCustomerFee(r: ServiceRequest, phone?: string) {
    if (!r.customerFee || !this.payments.inApp) return;
    const existing = await this.payments.latest({ requestId: r.id, purpose: 'service_fee' });
    if (existing && (existing.status === 'successful' || existing.status === 'pending')) return;
    await this.payments.request({
      userId: r.customerId,
      purpose: 'service_fee',
      amount: r.customerFee,
      phone: await this.payments.payerPhone(r.customerId, phone),
      description: `Okoa service fee for ${r.code}`,
      requestId: r.id,
    });
  }

  /** Lets a driver try the service fee again, e.g. from another number after a decline. */
  async retryCustomerFee(customerId: string, id: string, phone?: string) {
    const r = await this.load(id);
    if (r.customerId !== customerId) throw notFound('Request');
    if (!r.customerFee || !r.providerId || !ASSIGNED_REQUEST_STATUSES.includes(r.status)) {
      throw conflict('nothing_to_pay', 'There is no service fee to pay on this request');
    }
    await this.chargeCustomerFee(r, phone);
    await this.publish(id);
    return this.toDTO(await this.load(id), 'customer');
  }

  /** The driver settling the provider's bill: in the app with mobile money, or in cash. */
  async payBill(customerId: string, id: string, input: PayRequestInput) {
    const r = await this.load(id);
    if (r.customerId !== customerId) throw notFound('Request');
    if (!r.billedAt || r.amountDue === null || !r.providerId || !BILLABLE.includes(r.status)) {
      throw conflict('not_billed', 'Your provider has not sent the bill yet');
    }
    if (r.paidAt) throw conflict('already_paid', 'This job is already paid');
    const provider = await this.ctx.db.query.providers.findFirst({ where: eq(providers.id, r.providerId) });

    if (input.method === 'cash') {
      await this.ctx.db
        .update(serviceRequests)
        .set({ paymentMethod: 'cash' })
        .where(and(eq(serviceRequests.id, id), isNull(serviceRequests.paidAt)));
      if (provider) {
        await this.ctx.push.notifyUsers([provider.ownerId], {
          title: 'Paying in cash',
          body: `The customer will pay ${formatMoney(r.amountDue, r.currency)} in cash for ${r.code}.`,
          data: { type: 'job', requestId: id },
          channelId: 'jobs',
        });
      }
    } else {
      await this.payments.request({
        userId: customerId,
        purpose: 'job',
        amount: r.amountDue,
        phone: await this.payments.payerPhone(customerId, input.phone),
        description: `${provider?.businessName ?? 'Okoa'}, ${r.code}`,
        requestId: id,
        providerId: r.providerId,
      });
    }
    await this.publish(id);
    return this.toDTO(await this.load(id), 'customer');
  }

  /** A successful in-app payment for a job. If the job moved on without it, the money goes back. */
  private async onJobPaid(payment: MobilePayment) {
    const requestId = payment.requestId!;
    const [updated] = payment.providerId
      ? await this.ctx.db
          .update(serviceRequests)
          .set({ paymentMethod: 'mobile_money', paidAt: new Date() })
          .where(
            and(
              eq(serviceRequests.id, requestId),
              isNull(serviceRequests.paidAt),
              inArray(serviceRequests.status, BILLABLE),
              eq(serviceRequests.providerId, payment.providerId),
              eq(serviceRequests.amountDue, payment.amount),
            ),
          )
          .returning()
      : [];
    if (!updated) {
      await this.payments.refund(payment, 'job no longer payable');
      await this.publish(requestId);
      return;
    }

    await this.publish(requestId);
    const provider = await this.ctx.db.query.providers.findFirst({ where: eq(providers.id, updated.providerId!) });
    if (provider) {
      await this.ctx.push.notifyUsers([provider.ownerId], {
        title: 'Paid in the app',
        body: `${formatMoney(updated.amountDue ?? 0, updated.currency)} received for ${updated.code}. You can complete the job.`,
        data: { type: 'job', requestId },
        channelId: 'jobs',
      });
    }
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
    const { job } = await this.load(offer.requestId);
    // Breakdowns are billed to the provider on pairing, since the final price is only agreed on site.
    const pairingFee = chargedAtPairing(job) ? this.ctx.config.billing.pairingFee : 0;

    let accepted: ServiceRequest | undefined;
    try {
      accepted = await db.transaction(async (tx) => {
        const [request] = await tx
          .update(serviceRequests)
          // The provider's price is locked in the moment they accept.
          .set({
            status: 'accepted',
            providerId,
            acceptedAt: new Date(),
            quote,
            ...(pairingFee ? { serviceFee: pairingFee } : {}),
          })
          .where(and(eq(serviceRequests.id, offer.requestId), eq(serviceRequests.status, 'searching')))
          .returning();
        if (!request) return undefined;

        await this.billing.chargeServiceFee(tx, {
          providerId,
          requestId: request.id,
          amount: pairingFee,
          description: `Service fee, ${JOB_TYPE_CONFIG[job].label.toLowerCase()} pairing`,
        });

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
    try {
      await this.chargeCustomerFee(accepted);
    } catch (err) {
      // The driver can pay it from the request screen; the job goes ahead either way.
      this.ctx.log.warn({ err, requestId: accepted.id }, 'could not request the service fee');
    }
    await this.publish(accepted.id);

    const provider = await db.query.providers.findFirst({ where: eq(providers.id, providerId) });
    await this.ctx.push.notifyUsers([accepted.customerId], {
      title: 'Help is on the way',
      body: accepted.customerFee
        ? `${provider?.businessName ?? 'A provider'} accepted your request. Approve the ${formatMoney(accepted.customerFee, accepted.currency)} service fee on your phone.`
        : `${provider?.businessName ?? 'A provider'} accepted your request.`,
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

  async advance(providerId: string, id: string, to: RequestStatus) {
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

    // Breakdowns were charged on pairing; everything else is charged a percentage now.
    let fee = 0;
    if (to === 'completed') {
      if (r.amountDue === null || !r.billedAt) {
        throw new AppError(409, 'not_billed', 'Send the customer the bill before completing the job');
      }
      if (!r.paidAt) {
        throw new AppError(
          409,
          'not_paid',
          r.paymentMethod === 'cash'
            ? 'Confirm you have received the cash before completing the job'
            : 'The customer has not paid yet',
        );
      }
      patch.finalAmount = r.amountDue;
      if (!chargedAtPairing(r.job)) {
        fee = serviceFee(feeableAmount(r.amountDue, r.quote), this.ctx.config.billing.serviceFeePercent);
        patch.serviceFee = fee;
      }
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
        if (r.paymentMethod === 'mobile_money') {
          await this.billing.creditCollection(tx, {
            providerId,
            requestId: id,
            amount: r.amountDue!,
            description: `Paid in the app, ${JOB_TYPE_CONFIG[r.job].label.toLowerCase()}`,
          });
        }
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
   * Fixed-price jobs are billed at the locked quote. Repairs are billed at
   * whatever the provider and customer agreed after diagnosis.
   */
  /** A fixed job is billed at its locked price; a repair at the diagnosis fee plus the agreed repair. */
  private billAmount(r: ServiceRequest, repair: number | undefined): number {
    if (r.quote?.mode === 'fixed') return r.quote.amount;
    if (repair === undefined) {
      throw new AppError(
        422,
        'repair_price_required',
        'Enter the repair price you agreed with the customer, or 0 if they only want the diagnosis',
      );
    }
    return (r.quote?.amount ?? 0) + repair;
  }

  /**
   * The provider sends the driver what they owe. It can be sent again with a
   * new amount until the driver has paid, for when the price is renegotiated.
   */
  async sendBill(providerId: string, id: string, repair?: number) {
    const r = await this.load(id);
    if (r.providerId !== providerId) throw notFound('Job');
    if (!BILLABLE.includes(r.status)) {
      throw conflict('not_billable', 'You can send the bill once you are with the customer');
    }
    if (r.paidAt) throw conflict('already_paid', 'The customer has already paid');
    const latest = await this.payments.latest({ requestId: id, purpose: 'job' });
    if (latest?.status === 'pending') {
      throw conflict('payment_pending', 'The customer is approving a payment. Wait for it to go through.');
    }

    const amount = this.billAmount(r, repair);
    const now = new Date();
    const [updated] = await this.ctx.db
      .update(serviceRequests)
      .set({ amountDue: amount, billedAt: now, paymentMethod: null, paidAt: amount === 0 ? now : null })
      .where(and(eq(serviceRequests.id, id), isNull(serviceRequests.paidAt)))
      .returning();
    if (!updated) throw conflict('already_paid', 'The customer has already paid');

    await this.publish(id);
    const provider = await this.ctx.db.query.providers.findFirst({ where: eq(providers.id, providerId) });
    await this.ctx.push.notifyUsers([r.customerId], {
      title: 'Your bill is ready',
      body: `${provider?.businessName ?? 'Your provider'}: ${formatMoney(amount, r.currency)}. Pay in the app or in cash.`,
      data: { type: 'request', requestId: id },
    });
    return this.toDTO(updated, 'provider');
  }

  /** The provider confirming the driver paid them in cash. */
  async confirmCash(providerId: string, id: string) {
    const r = await this.load(id);
    if (r.providerId !== providerId) throw notFound('Job');
    if (!r.billedAt || !BILLABLE.includes(r.status)) throw conflict('not_billed', 'Send the bill first');
    if (r.paidAt) throw conflict('already_paid', 'This job is already paid');
    const latest = await this.payments.latest({ requestId: id, purpose: 'job' });
    if (latest?.status === 'pending') {
      throw conflict('payment_pending', 'The customer is paying in the app. Wait for it to go through.');
    }

    const [updated] = await this.ctx.db
      .update(serviceRequests)
      .set({ paymentMethod: 'cash', paidAt: new Date() })
      .where(and(eq(serviceRequests.id, id), isNull(serviceRequests.paidAt)))
      .returning();
    if (!updated) throw conflict('already_paid', 'This job is already paid');
    await this.publish(id);
    return this.toDTO(updated, 'provider');
  }

  /** A provider pulling out sends the request back to the pool instead of failing it. */
  async cancelByProvider(providerId: string, id: string, reason: string | null) {
    const r = await this.load(id);
    if (r.providerId !== providerId) throw notFound('Job');
    if (!canProviderCancel(r.status)) throw conflict('cannot_cancel', 'This job can no longer be cancelled');
    const latest = await this.payments.latest({ requestId: id, purpose: 'job' });
    if (r.paidAt || latest?.status === 'pending') {
      throw conflict('job_paid', 'The customer has paid for this job. Complete it, or call Okoa support.');
    }

    const [updated] = await this.ctx.db
      .update(serviceRequests)
      .set({
        status: 'searching',
        providerId: null,
        acceptedAt: null,
        arrivedAt: null,
        quote: null,
        serviceFee: null,
        amountDue: null,
        billedAt: null,
        paymentMethod: null,
      })
      .where(
        and(eq(serviceRequests.id, id), eq(serviceRequests.providerId, providerId), isNull(serviceRequests.paidAt)),
      )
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
