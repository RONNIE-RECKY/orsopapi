import {
  ACTIVE_REQUEST_STATUSES,
  ASSIGNED_REQUEST_STATUSES,
  CATALOG_CATEGORIES,
  CATALOG_KINDS,
  CHARGE_KINDS,
  DOCUMENT_STATUSES,
  DOCUMENT_TYPES,
  FULFILMENTS,
  ISSUE_TYPES,
  JOB_TYPES,
  MOBILE_PAYMENT_PURPOSES,
  MOBILE_PAYMENT_STATUSES,
  OFFER_STATUSES,
  ORDER_STATUSES,
  PART_CONDITIONS,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  PRICING_MODES,
  PROVIDER_STATUSES,
  PROVIDER_TYPES,
  REQUEST_STATUSES,
  SERVICE_KINDS,
  SETTLEMENT_METHODS,
  VEHICLE_CLASSES,
  type FuelOrder,
  type FuelPrices,
  type FuelType,
  type OrderLineDTO,
  type PriceGuide,
  type Quote,
  type RateCard,
  type VehicleSnapshot,
} from '@okoa/shared';
import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { geographyPoint } from './geography';

const id = () => uuid('id').primaryKey().defaultRandom();
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
const ts = (name: string) => timestamp(name, { withTimezone: true });
const statusList = (values: readonly string[]) => values.map((v) => `'${v}'`).join(', ');

export const providerType = pgEnum('provider_type', PROVIDER_TYPES);
export const providerStatus = pgEnum('provider_status', PROVIDER_STATUSES);
export const documentType = pgEnum('document_type', DOCUMENT_TYPES);
export const documentStatus = pgEnum('document_status', DOCUMENT_STATUSES);
export const serviceKind = pgEnum('service_kind', SERVICE_KINDS);
export const issueType = pgEnum('issue_type', ISSUE_TYPES);
export const requestStatus = pgEnum('request_status', REQUEST_STATUSES);
export const offerStatus = pgEnum('offer_status', OFFER_STATUSES);
export const vehicleClass = pgEnum('vehicle_class', VEHICLE_CLASSES);
export const jobType = pgEnum('job_type', JOB_TYPES);
export const pricingMode = pgEnum('pricing_mode', PRICING_MODES);
export const catalogKind = pgEnum('catalog_kind', CATALOG_KINDS);
export const catalogCategory = pgEnum('catalog_category', CATALOG_CATEGORIES);
export const partCondition = pgEnum('part_condition', PART_CONDITIONS);
export const orderStatus = pgEnum('order_status', ORDER_STATUSES);
export const fulfilment = pgEnum('fulfilment', FULFILMENTS);
export const chargeKind = pgEnum('charge_kind', CHARGE_KINDS);
export const paymentMethod = pgEnum('payment_method', PAYMENT_METHODS);
export const paymentStatus = pgEnum('payment_status', PAYMENT_STATUSES);
export const mobilePaymentPurpose = pgEnum('mobile_payment_purpose', MOBILE_PAYMENT_PURPOSES);
export const mobilePaymentStatus = pgEnum('mobile_payment_status', MOBILE_PAYMENT_STATUSES);
export const settlementMethod = pgEnum('settlement_method', SETTLEMENT_METHODS);
export const staffRole = pgEnum('staff_role', ['reviewer', 'admin']);
export const subjectKind = pgEnum('subject_kind', ['user', 'staff']);

export const users = pgTable('users', {
  id: id(),
  phone: text('phone').notNull().unique(),
  fullName: text('full_name'),
  email: text('email'),
  lastLocation: geographyPoint('last_location'),
  lastSeenAt: ts('last_seen_at'),
  blockedAt: ts('blocked_at'),
  deletedAt: ts('deleted_at'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const vehicles = pgTable(
  'vehicles',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    make: text('make').notNull(),
    model: text('model').notNull(),
    year: smallint('year'),
    plate: text('plate').notNull(),
    color: text('color'),
    vehicleClass: vehicleClass('vehicle_class').notNull().default('car'),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index('vehicles_user_idx').on(t.userId)],
);

export const pushTokens = pgTable(
  'push_tokens',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    token: text('token').notNull(),
    platform: text('platform').notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('push_tokens_token_idx').on(t.token), index('push_tokens_user_idx').on(t.userId)],
);

export const otpCodes = pgTable(
  'otp_codes',
  {
    id: id(),
    phone: text('phone').notNull(),
    codeHash: text('code_hash').notNull(),
    attempts: smallint('attempts').notNull().default(0),
    expiresAt: ts('expires_at').notNull(),
    consumedAt: ts('consumed_at'),
    createdAt: createdAt(),
  },
  (t) => [index('otp_codes_phone_created_idx').on(t.phone, t.createdAt)],
);

export const staff = pgTable('staff', {
  id: id(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  role: staffRole('role').notNull().default('reviewer'),
  passwordHash: text('password_hash').notNull(),
  disabledAt: ts('disabled_at'),
  lastLoginAt: ts('last_login_at'),
  createdAt: createdAt(),
});

/**
 * One row per refresh token. Rotating a token adds a row to the same family, so
 * a family is one sign-in on one device and is what access tokens point at.
 */
export const sessions = pgTable(
  'sessions',
  {
    id: id(),
    familyId: uuid('family_id').notNull(),
    subjectKind: subjectKind('subject_kind').notNull(),
    subjectId: uuid('subject_id').notNull(),
    tokenHash: text('token_hash').notNull(),
    userAgent: text('user_agent'),
    device: text('device'),
    expiresAt: ts('expires_at').notNull(),
    revokedAt: ts('revoked_at'),
    replacedBy: uuid('replaced_by'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('sessions_token_hash_idx').on(t.tokenHash),
    index('sessions_subject_idx').on(t.subjectId),
    index('sessions_family_idx').on(t.familyId),
  ],
);

/** Failed console sign-ins per email, counted however many networks the guesses come from. */
export const loginFailures = pgTable('login_failures', {
  email: text('email').primaryKey(),
  failures: integer('failures').notNull().default(0),
  windowStartedAt: ts('window_started_at').notNull().defaultNow(),
  lockedUntil: ts('locked_until'),
});

export const providers = pgTable(
  'providers',
  {
    id: id(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    type: providerType('type').notNull(),
    status: providerStatus('status').notNull().default('draft'),
    statusReason: text('status_reason'),
    businessName: text('business_name').notNull(),
    ownerName: text('owner_name').notNull(),
    description: text('description'),
    contactPhone: text('contact_phone'),
    whatsapp: text('whatsapp'),
    address: text('address'),
    location: geographyPoint('location'),
    serviceRadiusKm: smallint('service_radius_km').notNull().default(15),
    offersMobileService: boolean('offers_mobile_service').notNull().default(true),
    openingHours: text('opening_hours'),
    services: text('services')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    fuelPrices: jsonb('fuel_prices').$type<FuelPrices>(),
    fuelOutOfStock: text('fuel_out_of_stock')
      .array()
      .$type<FuelType[]>()
      .notNull()
      .default(sql`'{}'::text[]`),
    rates: jsonb('rates')
      .$type<RateCard>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    photoKey: text('photo_key'),

    /** Free trial end, set when the business is first approved. */
    trialEndsAt: ts('trial_ends_at'),
    /** When the next monthly subscription charge is raised. */
    billingRenewsAt: ts('billing_renews_at'),
    /** Set while an unpaid balance is past the grace period. Overdue businesses get no work. */
    billingOverdueSince: ts('billing_overdue_since'),

    isOnline: boolean('is_online').notNull().default(false),
    liveLocation: geographyPoint('live_location'),
    lastSeenAt: ts('last_seen_at'),

    ratingAvg: numeric('rating_avg', { precision: 3, scale: 2, mode: 'number' }).notNull().default(0),
    ratingCount: integer('rating_count').notNull().default(0),
    jobsCompleted: integer('jobs_completed').notNull().default(0),
    offersReceived: integer('offers_received').notNull().default(0),
    offersAccepted: integer('offers_accepted').notNull().default(0),

    submittedAt: ts('submitted_at'),
    reviewedAt: ts('reviewed_at'),
    reviewedBy: uuid('reviewed_by').references(() => staff.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('providers_owner_idx').on(t.ownerId),
    index('providers_status_type_idx').on(t.status, t.type),
    index('providers_location_gix').using('gist', t.location),
    index('providers_live_location_gix').using('gist', t.liveLocation),
  ],
);

export const providerDocuments = pgTable(
  'provider_documents',
  {
    id: id(),
    providerId: uuid('provider_id')
      .notNull()
      .references(() => providers.id, { onDelete: 'cascade' }),
    type: documentType('type').notNull(),
    status: documentStatus('status').notNull().default('pending'),
    fileKey: text('file_key').notNull(),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    rejectionReason: text('rejection_reason'),
    reviewedBy: uuid('reviewed_by').references(() => staff.id),
    reviewedAt: ts('reviewed_at'),
    createdAt: createdAt(),
  },
  (t) => [index('provider_documents_provider_idx').on(t.providerId, t.type)],
);

export const serviceRequests = pgTable(
  'service_requests',
  {
    id: id(),
    code: text('code').notNull().unique(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => users.id),
    providerId: uuid('provider_id').references(() => providers.id),
    /** A business the driver picked; only it is offered the job. */
    targetProviderId: uuid('target_provider_id').references(() => providers.id),
    service: serviceKind('service').notNull(),
    issue: issueType('issue'),
    job: jobType('job').notNull().default('repair'),
    pricingMode: pricingMode('pricing_mode').notNull().default('estimate'),
    status: requestStatus('status').notNull().default('searching'),
    notes: text('notes'),
    vehicle: jsonb('vehicle').$type<VehicleSnapshot>(),
    pickup: geographyPoint('pickup').notNull(),
    pickupAddress: text('pickup_address'),
    dropoff: geographyPoint('dropoff'),
    dropoffAddress: text('dropoff_address'),
    fuel: jsonb('fuel').$type<FuelOrder>(),
    estimate: jsonb('estimate').$type<PriceGuide>(),
    quote: jsonb('quote').$type<Quote>(),
    finalAmount: integer('final_amount'),
    serviceFee: integer('service_fee'),
    /** Okoa's fee to the driver, charged when a provider is paired. */
    customerFee: integer('customer_fee'),
    /** The bill the provider sent: the locked price, or the repair price agreed on site. */
    amountDue: integer('amount_due'),
    billedAt: ts('billed_at'),
    paymentMethod: settlementMethod('payment_method'),
    paidAt: ts('paid_at'),
    currency: text('currency').notNull().default('UGX'),
    dispatchRound: smallint('dispatch_round').notNull().default(0),
    customerLocation: geographyPoint('customer_location'),
    acceptedAt: ts('accepted_at'),
    arrivedAt: ts('arrived_at'),
    startedAt: ts('started_at'),
    completedAt: ts('completed_at'),
    cancelledAt: ts('cancelled_at'),
    cancelledBy: text('cancelled_by'),
    cancelReason: text('cancel_reason'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('service_requests_customer_idx').on(t.customerId, t.createdAt),
    index('service_requests_provider_idx').on(t.providerId, t.createdAt),
    // One open request per customer and one assigned job per provider, enforced by
    // the database so concurrent accepts cannot double-book anyone.
    uniqueIndex('service_requests_one_open_per_customer_idx')
      .on(t.customerId)
      .where(sql.raw(`status in (${statusList(ACTIVE_REQUEST_STATUSES)})`)),
    uniqueIndex('service_requests_one_job_per_provider_idx')
      .on(t.providerId)
      .where(sql.raw(`status in (${statusList(ASSIGNED_REQUEST_STATUSES)})`)),
    index('service_requests_status_idx').on(t.status, t.createdAt),
  ],
);

export const requestOffers = pgTable(
  'request_offers',
  {
    id: id(),
    requestId: uuid('request_id')
      .notNull()
      .references(() => serviceRequests.id, { onDelete: 'cascade' }),
    providerId: uuid('provider_id')
      .notNull()
      .references(() => providers.id, { onDelete: 'cascade' }),
    status: offerStatus('status').notNull().default('pending'),
    distanceM: integer('distance_m').notNull(),
    quote: jsonb('quote').$type<Quote>(),
    round: smallint('round').notNull(),
    expiresAt: ts('expires_at').notNull(),
    respondedAt: ts('responded_at'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('request_offers_request_provider_idx').on(t.requestId, t.providerId),
    index('request_offers_provider_status_idx').on(t.providerId, t.status),
    index('request_offers_pending_expiry_idx')
      .on(t.expiresAt)
      .where(sql`status = 'pending'`),
  ],
);

export const requestEvents = pgTable(
  'request_events',
  {
    id: id(),
    requestId: uuid('request_id')
      .notNull()
      .references(() => serviceRequests.id, { onDelete: 'cascade' }),
    status: requestStatus('status').notNull(),
    actor: text('actor').notNull(),
    note: text('note'),
    createdAt: createdAt(),
  },
  (t) => [index('request_events_request_idx').on(t.requestId, t.createdAt)],
);

export const ratings = pgTable(
  'ratings',
  {
    id: id(),
    requestId: uuid('request_id')
      .notNull()
      .references(() => serviceRequests.id, { onDelete: 'cascade' }),
    providerId: uuid('provider_id')
      .notNull()
      .references(() => providers.id, { onDelete: 'cascade' }),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => users.id),
    score: smallint('score').notNull(),
    comment: text('comment'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('ratings_request_idx').on(t.requestId),
    index('ratings_provider_idx').on(t.providerId, t.createdAt),
  ],
);

export const catalogItems = pgTable(
  'catalog_items',
  {
    id: id(),
    providerId: uuid('provider_id')
      .notNull()
      .references(() => providers.id, { onDelete: 'cascade' }),
    kind: catalogKind('kind').notNull(),
    category: catalogCategory('category').notNull(),
    name: text('name').notNull(),
    description: text('description'),
    brand: text('brand'),
    condition: partCondition('condition'),
    price: integer('price').notNull(),
    currency: text('currency').notNull().default('UGX'),
    stock: integer('stock'),
    vehicleFit: text('vehicle_fit'),
    durationMinutes: integer('duration_minutes'),
    fittingPrice: integer('fitting_price'),
    photoKey: text('photo_key'),
    isActive: boolean('is_active').notNull().default(true),
    /** Items are archived rather than deleted so past orders keep their history. */
    archivedAt: ts('archived_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('catalog_items_provider_idx').on(t.providerId, t.createdAt),
    index('catalog_items_kind_category_idx').on(t.kind, t.category),
  ],
);

export const orders = pgTable(
  'orders',
  {
    id: id(),
    code: text('code').notNull().unique(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => users.id),
    providerId: uuid('provider_id')
      .notNull()
      .references(() => providers.id),
    status: orderStatus('status').notNull().default('placed'),
    fulfilment: fulfilment('fulfilment').notNull(),
    lines: jsonb('lines').$type<OrderLineDTO[]>().notNull(),
    subtotal: integer('subtotal').notNull(),
    deliveryFee: integer('delivery_fee').notNull().default(0),
    total: integer('total').notNull(),
    currency: text('currency').notNull().default('UGX'),
    notes: text('notes'),
    deliveryLocation: geographyPoint('delivery_location'),
    deliveryAddress: text('delivery_address'),
    vehicle: jsonb('vehicle').$type<VehicleSnapshot>(),
    serviceFee: integer('service_fee'),
    paymentMethod: settlementMethod('payment_method').notNull().default('cash'),
    paidAt: ts('paid_at'),
    reason: text('reason'),
    acceptedAt: ts('accepted_at'),
    readyAt: ts('ready_at'),
    completedAt: ts('completed_at'),
    cancelledAt: ts('cancelled_at'),
    cancelledBy: text('cancelled_by'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('orders_customer_idx').on(t.customerId, t.createdAt),
    index('orders_provider_idx').on(t.providerId, t.status, t.createdAt),
    index('orders_status_idx').on(t.status, t.createdAt),
  ],
);

export const billingCharges = pgTable(
  'billing_charges',
  {
    id: id(),
    providerId: uuid('provider_id')
      .notNull()
      .references(() => providers.id, { onDelete: 'cascade' }),
    kind: chargeKind('kind').notNull(),
    /** Negative amounts are credits. */
    amount: integer('amount').notNull(),
    currency: text('currency').notNull().default('UGX'),
    description: text('description').notNull(),
    requestId: uuid('request_id').references(() => serviceRequests.id),
    orderId: uuid('order_id').references(() => orders.id),
    periodStart: ts('period_start'),
    periodEnd: ts('period_end'),
    createdBy: uuid('created_by').references(() => staff.id),
    createdAt: createdAt(),
  },
  (t) => [
    index('billing_charges_provider_idx').on(t.providerId, t.createdAt),
    // Each kind of charge is raised once per job (and provider) or order, however often the code runs.
    uniqueIndex('billing_charges_request_kind_idx')
      .on(t.requestId, t.providerId, t.kind)
      .where(sql`request_id is not null`),
    uniqueIndex('billing_charges_order_kind_idx')
      .on(t.orderId, t.kind)
      .where(sql`order_id is not null`),
    uniqueIndex('billing_charges_period_idx')
      .on(t.providerId, t.periodStart)
      .where(sql`kind = 'subscription'`),
  ],
);

export const billingPayments = pgTable(
  'billing_payments',
  {
    id: id(),
    providerId: uuid('provider_id')
      .notNull()
      .references(() => providers.id, { onDelete: 'cascade' }),
    amount: integer('amount').notNull(),
    currency: text('currency').notNull().default('UGX'),
    method: paymentMethod('method').notNull(),
    status: paymentStatus('status').notNull().default('pending'),
    reference: text('reference').notNull(),
    phone: text('phone'),
    note: text('note'),
    recordedBy: uuid('recorded_by').references(() => staff.id),
    confirmedBy: uuid('confirmed_by').references(() => staff.id),
    confirmedAt: ts('confirmed_at'),
    createdAt: createdAt(),
  },
  (t) => [
    index('billing_payments_provider_idx').on(t.providerId, t.createdAt),
    index('billing_payments_status_idx').on(t.status, t.createdAt),
  ],
);

export const mobilePayments = pgTable(
  'mobile_payments',
  {
    id: id(),
    /** Ours, shown to the payer and sent to the gateway as the external id. */
    reference: text('reference').notNull().unique(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    purpose: mobilePaymentPurpose('purpose').notNull(),
    requestId: uuid('request_id').references(() => serviceRequests.id),
    orderId: uuid('order_id').references(() => orders.id),
    /** The business the money is for, or the business paying its Okoa bill. */
    providerId: uuid('provider_id').references(() => providers.id),
    amount: integer('amount').notNull(),
    currency: text('currency').notNull().default('UGX'),
    phone: text('phone').notNull(),
    status: mobilePaymentStatus('status').notNull().default('pending'),
    gateway: text('gateway').notNull(),
    /** The gateway's id for the payment request. */
    externalRef: text('external_ref'),
    failureReason: text('failure_reason'),
    refundReference: text('refund_reference'),
    refundedBy: uuid('refunded_by').references(() => staff.id),
    refundedAt: ts('refunded_at'),
    completedAt: ts('completed_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('mobile_payments_status_idx').on(t.status, t.createdAt),
    index('mobile_payments_user_idx').on(t.userId, t.createdAt),
    // Nobody is asked to pay twice for the same thing while a payment is live.
    uniqueIndex('mobile_payments_request_purpose_idx')
      .on(t.requestId, t.purpose)
      .where(sql`request_id is not null and status in ('pending', 'successful')`),
    uniqueIndex('mobile_payments_order_idx')
      .on(t.orderId)
      .where(sql`order_id is not null and status in ('pending', 'successful')`),
  ],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: id(),
    staffId: uuid('staff_id').references(() => staff.id),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: uuid('entity_id').notNull(),
    note: text('note'),
    meta: jsonb('meta'),
    createdAt: createdAt(),
  },
  (t) => [index('audit_logs_entity_idx').on(t.entityType, t.entityId, t.createdAt)],
);

export type User = typeof users.$inferSelect;
export type Provider = typeof providers.$inferSelect;
export type ProviderDocument = typeof providerDocuments.$inferSelect;
export type ServiceRequest = typeof serviceRequests.$inferSelect;
export type RequestOffer = typeof requestOffers.$inferSelect;
export type Staff = typeof staff.$inferSelect;
export type Vehicle = typeof vehicles.$inferSelect;
export type CatalogItem = typeof catalogItems.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type BillingCharge = typeof billingCharges.$inferSelect;
export type BillingPayment = typeof billingPayments.$inferSelect;
export type MobilePayment = typeof mobilePayments.$inferSelect;
