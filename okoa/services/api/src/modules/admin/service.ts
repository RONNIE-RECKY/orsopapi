import {
  ACTIVE_REQUEST_STATUSES,
  ASSIGNED_REQUEST_STATUSES,
  OPEN_ORDER_STATUSES,
  PROVIDER_STATUS_LABEL,
  PROVIDER_TYPES,
  type AdminProviderDetailDTO,
  type LiveMapDTO,
  type AdminProviderRowDTO,
  type AdminRequestRowDTO,
  type AdminStatsDTO,
  type DocumentType,
  type Paginated,
  type ProviderStatus,
  type ProviderType,
  type RequestStatus,
  type StaffSessionDTO,
} from '@okoa/shared';
import { and, count, desc, eq, gt, gte, ilike, inArray, isNotNull, or, sql, type SQL } from 'drizzle-orm';
import type { AppContext } from '../../context';
import {
  auditLogs,
  billingCharges,
  loginFailures,
  orders,
  providerDocuments,
  providers,
  serviceRequests,
  staff,
  users,
  type Provider,
} from '../../db/schema';
import { hashPassword, randomToken, verifyPassword } from '../../lib/crypto';
import type { ClientInfo } from '../../lib/device';
import { AppError, conflict, notFound, tooMany, unauthorized } from '../../lib/errors';
import { startOfMonth } from '../../lib/time';
import type { AuthService } from '../auth/service';
import type { BillingService } from '../billing/service';
import type { OrderService } from '../shop/orders';
import { currentDocuments, requirementsFor, toProfileDTO } from '../providers/mappers';

type Decision = 'approve' | 'request_changes' | 'reject' | 'suspend' | 'reinstate';

const TRANSITIONS: Record<Decision, { from: ProviderStatus[]; to: ProviderStatus }> = {
  approve: { from: ['pending_review'], to: 'approved' },
  request_changes: { from: ['pending_review'], to: 'changes_requested' },
  reject: { from: ['pending_review', 'changes_requested'], to: 'rejected' },
  suspend: { from: ['approved'], to: 'suspended' },
  reinstate: { from: ['suspended'], to: 'approved' },
};

const PROVIDER_MESSAGES: Record<Decision, (reason: string | null) => { title: string; body: string }> = {
  approve: () => ({
    title: 'You are verified',
    body: 'Your business is live on Okoa. Go online to start receiving jobs.',
  }),
  request_changes: (r) => ({ title: 'Action needed on your profile', body: r ?? 'Some documents need to be updated.' }),
  reject: (r) => ({ title: 'Application not approved', body: r ?? 'Your application was not approved.' }),
  suspend: (r) => ({ title: 'Account suspended', body: r ?? 'Contact support for details.' }),
  reinstate: () => ({ title: 'Account reinstated', body: 'You can go online and receive jobs again.' }),
};

/** Wrong passwords allowed per email before the console stops accepting any for a while. */
const LOGIN_FAILURES_BEFORE_LOCK = 5;
const LOGIN_WINDOW_MS = 15 * 60_000;

export interface StaffSignIn {
  session: StaffSessionDTO;
  refreshToken: string;
}

type LoginFailure = typeof loginFailures.$inferSelect;

export class AdminService {
  /** Compared against when an email is unknown so response time does not reveal valid accounts. */
  private readonly decoyHash = hashPassword(randomToken());

  constructor(
    private readonly ctx: AppContext,
    private readonly auth: AuthService,
    readonly billing: BillingService,
    readonly orders: OrderService,
  ) {}

  /**
   * Locks an email after repeated wrong passwords, whether or not a staff member
   * has that email, so the lock itself does not reveal which accounts exist.
   */
  async login(rawEmail: string, password: string, client: ClientInfo): Promise<StaffSignIn> {
    const { db } = this.ctx;
    const email = rawEmail.trim().toLowerCase();
    const failure = await db.query.loginFailures.findFirst({ where: eq(loginFailures.email, email) });
    if (failure?.lockedUntil && failure.lockedUntil > new Date()) {
      throw tooMany('Too many wrong passwords. Try again in 15 minutes or ask an admin to reset yours.');
    }

    const member = await db.query.staff.findFirst({ where: eq(staff.email, email) });
    const ok = await verifyPassword(password, member?.passwordHash ?? (await this.decoyHash));
    if (!member || !ok || member.disabledAt) {
      await this.recordLoginFailure(email, failure);
      throw unauthorized('Email or password is incorrect');
    }

    if (failure) await db.delete(loginFailures).where(eq(loginFailures.email, email));
    await db.update(staff).set({ lastLoginAt: new Date() }).where(eq(staff.id, member.id));
    const { accessToken, refreshToken, expiresIn } = await this.auth.issue(
      { sub: member.id, kind: 'staff', role: member.role },
      client,
    );
    return { refreshToken, session: { accessToken, expiresIn, staff: this.staffDTO(member) } };
  }

  private async recordLoginFailure(email: string, previous: LoginFailure | undefined) {
    const now = new Date();
    const fresh = !previous || now.getTime() - previous.windowStartedAt.getTime() > LOGIN_WINDOW_MS;
    const failures = fresh ? 1 : previous.failures + 1;
    const values = {
      failures,
      windowStartedAt: fresh ? now : previous.windowStartedAt,
      lockedUntil: failures >= LOGIN_FAILURES_BEFORE_LOCK ? new Date(now.getTime() + LOGIN_WINDOW_MS) : null,
    };
    await this.ctx.db
      .insert(loginFailures)
      .values({ email, ...values })
      .onConflictDoUpdate({ target: loginFailures.email, set: values });
    if (values.lockedUntil) this.ctx.log.warn({ failures }, 'console sign-in locked after repeated wrong passwords');
  }

  async refreshSession(refreshToken: string, client: ClientInfo): Promise<StaffSignIn> {
    const issued = await this.auth.refresh(refreshToken, 'staff', client);
    const member = await this.ctx.db.query.staff.findFirst({ where: eq(staff.id, issued.subject.sub) });
    if (!member) throw unauthorized();
    return {
      refreshToken: issued.refreshToken,
      session: { accessToken: issued.accessToken, expiresIn: issued.expiresIn, staff: this.staffDTO(member) },
    };
  }

  private staffDTO(member: typeof staff.$inferSelect) {
    return { id: member.id, email: member.email, name: member.name, role: member.role };
  }

  async me(staffId: string) {
    const member = await this.ctx.db.query.staff.findFirst({ where: eq(staff.id, staffId) });
    if (!member) throw notFound('Staff member');
    return this.staffDTO(member);
  }

  async stats(): Promise<AdminStatsDTO> {
    const { db } = this.ctx;
    const [byStatus, byType, [active], [completed], [customers], [online], [openOrders], [fees], overview] =
      await Promise.all([
        db.select({ status: providers.status, n: count() }).from(providers).groupBy(providers.status),
        db
          .select({ type: providers.type, n: count() })
          .from(providers)
          .where(eq(providers.status, 'approved'))
          .groupBy(providers.type),
        db
          .select({ n: count() })
          .from(serviceRequests)
          .where(inArray(serviceRequests.status, ['searching', 'accepted', 'en_route', 'arrived', 'in_progress'])),
        db
          .select({ n: count() })
          .from(serviceRequests)
          .where(
            and(
              eq(serviceRequests.status, 'completed'),
              sql`${serviceRequests.completedAt} >= date_trunc('day', now())`,
            ),
          ),
        db.select({ n: count() }).from(users),
        db
          .select({ n: count() })
          .from(providers)
          .where(and(eq(providers.isOnline, true), sql`${providers.lastSeenAt} > now() - interval '3 minutes'`)),
        db.select({ n: count() }).from(orders).where(inArray(orders.status, OPEN_ORDER_STATUSES)),
        db
          .select({ n: sql<number>`coalesce(sum(${billingCharges.amount}), 0)::int` })
          .from(billingCharges)
          .where(and(eq(billingCharges.kind, 'service_fee'), gte(billingCharges.createdAt, startOfMonth()))),
        this.billing.overview(),
      ]);

    const statusCount = (s: ProviderStatus) => byStatus.find((r) => r.status === s)?.n ?? 0;
    const providersByType = Object.fromEntries(
      PROVIDER_TYPES.map((t) => [t, byType.find((r) => r.type === t)?.n ?? 0]),
    ) as Record<ProviderType, number>;

    return {
      pendingReviews: statusCount('pending_review'),
      approvedProviders: statusCount('approved'),
      providersOnline: online?.n ?? 0,
      activeRequests: active?.n ?? 0,
      completedToday: completed?.n ?? 0,
      customers: customers?.n ?? 0,
      openOrders: openOrders?.n ?? 0,
      feesThisMonth: fees?.n ?? 0,
      outstandingBalance: overview.outstanding,
      providersByType,
    };
  }

  async listProviders(q: {
    status?: ProviderStatus;
    type?: ProviderType;
    q?: string;
    page: number;
    pageSize: number;
  }): Promise<Paginated<AdminProviderRowDTO>> {
    const { db } = this.ctx;
    const filters: (SQL | undefined)[] = [
      q.status ? eq(providers.status, q.status) : undefined,
      q.type ? eq(providers.type, q.type) : undefined,
    ];
    if (q.q) {
      const term = `%${q.q.replace(/[%_]/g, '')}%`;
      filters.push(or(ilike(providers.businessName, term), ilike(providers.ownerName, term), ilike(users.phone, term)));
    }
    const where = and(...filters);

    const pendingDocs = sql<number>`(select count(*) from ${providerDocuments} d where d.provider_id = ${providers.id} and d.status = 'pending')::int`;
    const totalDocs = sql<number>`(select count(*) from ${providerDocuments} d where d.provider_id = ${providers.id} and d.status <> 'superseded')::int`;

    const [rows, [total]] = await Promise.all([
      db
        .select({ provider: providers, ownerPhone: users.phone, pendingDocs, totalDocs })
        .from(providers)
        .innerJoin(users, eq(users.id, providers.ownerId))
        .where(where)
        // Oldest submissions first so the queue is worked in order.
        .orderBy(
          q.status === 'pending_review' ? sql`${providers.submittedAt} asc nulls last` : desc(providers.createdAt),
        )
        .limit(q.pageSize)
        .offset((q.page - 1) * q.pageSize),
      db.select({ n: count() }).from(providers).innerJoin(users, eq(users.id, providers.ownerId)).where(where),
    ]);

    return {
      items: rows.map(({ provider: p, ownerPhone, pendingDocs, totalDocs }) => ({
        id: p.id,
        type: p.type,
        status: p.status,
        businessName: p.businessName,
        ownerName: p.ownerName,
        ownerPhone,
        address: p.address,
        submittedAt: p.submittedAt?.toISOString() ?? null,
        createdAt: p.createdAt.toISOString(),
        documentsPending: pendingDocs,
        documentsTotal: totalDocs,
      })),
      total: total?.n ?? 0,
      page: q.page,
      pageSize: q.pageSize,
    };
  }

  private async loadProvider(id: string): Promise<Provider> {
    const provider = await this.ctx.db.query.providers.findFirst({ where: eq(providers.id, id) });
    if (!provider) throw notFound('Provider');
    return provider;
  }

  async providerDetail(id: string): Promise<AdminProviderDetailDTO> {
    const { db, storage } = this.ctx;
    const provider = await this.loadProvider(id);
    const [docs, owner, audit] = await Promise.all([
      db.select().from(providerDocuments).where(eq(providerDocuments.providerId, id)),
      db.query.users.findFirst({ where: eq(users.id, provider.ownerId) }),
      db
        .select({ log: auditLogs, staffName: staff.name })
        .from(auditLogs)
        .leftJoin(staff, eq(staff.id, auditLogs.staffId))
        .where(and(eq(auditLogs.entityType, 'provider'), eq(auditLogs.entityId, id)))
        .orderBy(desc(auditLogs.createdAt))
        .limit(50),
    ]);

    const billed = provider.trialEndsAt !== null || provider.status === 'approved' || provider.status === 'suspended';
    return {
      ...(await toProfileDTO(provider, docs, storage)),
      billing: billed ? await this.billing.summary(provider) : null,
      ownerId: provider.ownerId,
      ownerPhone: owner?.phone ?? '',
      audit: audit.map(({ log, staffName }) => ({
        id: log.id,
        action: log.action,
        actorName: staffName ?? 'Provider',
        note: log.note,
        documentType: (log.meta as { documentType?: DocumentType } | null)?.documentType ?? null,
        createdAt: log.createdAt.toISOString(),
      })),
    };
  }

  async reviewDocument(staffId: string, documentId: string, decision: 'approve' | 'reject', reason: string | null) {
    const { db } = this.ctx;
    const doc = await db.query.providerDocuments.findFirst({ where: eq(providerDocuments.id, documentId) });
    if (!doc) throw notFound('Document');
    if (doc.status === 'superseded') throw conflict('document_superseded', 'A newer version of this document exists');

    await db.transaction(async (tx) => {
      await tx
        .update(providerDocuments)
        .set({
          status: decision === 'approve' ? 'approved' : 'rejected',
          rejectionReason: decision === 'reject' ? reason : null,
          reviewedBy: staffId,
          reviewedAt: new Date(),
        })
        .where(eq(providerDocuments.id, documentId));

      if (doc.type === 'owner_photo') {
        await tx
          .update(providers)
          .set({ photoKey: decision === 'approve' ? doc.fileKey : null })
          .where(eq(providers.id, doc.providerId));
      }

      await tx.insert(auditLogs).values({
        staffId,
        action: decision === 'approve' ? 'document.approved' : 'document.rejected',
        entityType: 'provider',
        entityId: doc.providerId,
        note: reason,
        meta: { documentId, documentType: doc.type },
      });
    });

    return this.providerDetail(doc.providerId);
  }

  async decide(staffId: string, providerId: string, decision: Decision, reason: string | null) {
    const { db, realtime, push } = this.ctx;
    const provider = await this.loadProvider(providerId);
    const rule = TRANSITIONS[decision];

    if (!rule.from.includes(provider.status)) {
      throw conflict(
        'invalid_transition',
        `Cannot ${decision.replace('_', ' ')} a provider that is ${PROVIDER_STATUS_LABEL[provider.status].toLowerCase()}`,
      );
    }

    if (decision === 'approve') {
      const docs = await db.select().from(providerDocuments).where(eq(providerDocuments.providerId, providerId));
      const outstanding = requirementsFor(provider, docs).filter((r) => r.required && r.status !== 'approved');
      if (outstanding.length > 0) {
        throw new AppError(422, 'documents_not_approved', 'Approve every required document first', {
          outstanding: outstanding.map((r) => r.type),
        });
      }
      if (!provider.location) throw new AppError(422, 'missing_location', 'The provider has not set a location');
    }

    if (decision === 'request_changes') {
      const docs = await db.select().from(providerDocuments).where(eq(providerDocuments.providerId, providerId));
      const hasRejected = [...currentDocuments(docs).values()].some((d) => d.status === 'rejected');
      if (!hasRejected && !reason) {
        throw new AppError(422, 'nothing_to_change', 'Reject a document or explain what needs to change');
      }
    }

    const now = new Date();
    // The free trial starts the first time a business is approved. A reinstated
    // business is not billed for the months it was suspended.
    const billingStart =
      decision === 'approve' && !provider.trialEndsAt
        ? this.billing.trialFields(now)
        : decision === 'reinstate' && provider.billingRenewsAt && provider.billingRenewsAt < now
          ? { billingRenewsAt: now }
          : {};

    await db.transaction(async (tx) => {
      await tx
        .update(providers)
        .set({
          status: rule.to,
          statusReason: decision === 'approve' || decision === 'reinstate' ? null : reason,
          reviewedAt: now,
          reviewedBy: staffId,
          ...(decision === 'suspend' ? { isOnline: false } : {}),
          ...billingStart,
        })
        .where(eq(providers.id, providerId));
      await tx.insert(auditLogs).values({
        staffId,
        action: `provider.${decision}`,
        entityType: 'provider',
        entityId: providerId,
        note: reason,
      });
    });

    realtime.toUser(provider.ownerId, 'provider:status', { status: rule.to, reason });
    await push.notifyUsers([provider.ownerId], {
      ...PROVIDER_MESSAGES[decision](reason),
      data: { type: 'verification', status: rule.to },
    });
    return this.providerDetail(providerId);
  }

  async listRequests(q: {
    status?: RequestStatus;
    page: number;
    pageSize: number;
  }): Promise<Paginated<AdminRequestRowDTO>> {
    const { db } = this.ctx;
    const where = q.status ? eq(serviceRequests.status, q.status) : undefined;
    const [rows, [total]] = await Promise.all([
      db
        .select({ r: serviceRequests, customerPhone: users.phone, providerName: providers.businessName })
        .from(serviceRequests)
        .innerJoin(users, eq(users.id, serviceRequests.customerId))
        .leftJoin(providers, eq(providers.id, serviceRequests.providerId))
        .where(where)
        .orderBy(desc(serviceRequests.createdAt))
        .limit(q.pageSize)
        .offset((q.page - 1) * q.pageSize),
      db.select({ n: count() }).from(serviceRequests).where(where),
    ]);

    return {
      items: rows.map(({ r, customerPhone, providerName }) => ({
        id: r.id,
        code: r.code,
        service: r.service,
        status: r.status,
        job: r.job,
        pricingMode: r.pricingMode,
        customerPhone,
        providerName,
        pickupAddress: r.pickupAddress,
        price: r.quote?.amount ?? r.estimate?.low ?? null,
        finalAmount: r.finalAmount,
        serviceFee: r.serviceFee,
        createdAt: r.createdAt.toISOString(),
      })),
      total: total?.n ?? 0,
      page: q.page,
      pageSize: q.pageSize,
    };
  }

  /** Where partners and open requests are right now, for the operations map. */
  async live(): Promise<LiveMapDTO> {
    const { db, config } = this.ctx;
    const staleAfter = new Date(Date.now() - config.dispatch.providerStaleSeconds * 1000);
    const assigned = sql.raw(ASSIGNED_REQUEST_STATUSES.map((s) => `'${s}'`).join(', '));

    const [online, open] = await Promise.all([
      db
        .select({
          provider: providers,
          jobCode: sql<
            string | null
          >`(select r.code from ${serviceRequests} r where r.provider_id = ${providers.id} and r.status in (${assigned}) limit 1)`,
        })
        .from(providers)
        .where(
          and(
            eq(providers.status, 'approved'),
            eq(providers.isOnline, true),
            isNotNull(providers.liveLocation),
            gt(providers.lastSeenAt, staleAfter),
          ),
        )
        .limit(500),
      db
        .select({ r: serviceRequests, providerName: providers.businessName })
        .from(serviceRequests)
        .leftJoin(providers, eq(providers.id, serviceRequests.providerId))
        .where(inArray(serviceRequests.status, ACTIVE_REQUEST_STATUSES))
        .orderBy(desc(serviceRequests.createdAt))
        .limit(200),
    ]);

    return {
      providers: online.map(({ provider: p, jobCode }) => ({
        id: p.id,
        businessName: p.businessName,
        type: p.type,
        state: jobCode ? 'on_job' : 'available',
        location: p.liveLocation!,
        lastSeenAt: p.lastSeenAt?.toISOString() ?? null,
        jobCode,
      })),
      requests: open.map(({ r, providerName }) => ({
        id: r.id,
        code: r.code,
        service: r.service,
        job: r.job,
        status: r.status,
        pickup: r.pickup,
        pickupAddress: r.pickupAddress,
        dropoff: r.dropoff,
        customerLocation: r.customerLocation,
        providerId: r.providerId,
        providerName,
        createdAt: r.createdAt.toISOString(),
      })),
      generatedAt: new Date().toISOString(),
    };
  }
}
