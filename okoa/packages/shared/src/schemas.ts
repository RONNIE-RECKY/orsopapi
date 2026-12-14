import { z } from 'zod';
import { BILLING_STANDINGS, PAYMENT_METHODS } from './billing';
import {
  CATALOG_CATEGORIES,
  CATALOG_KINDS,
  CATEGORY_CONFIG,
  FULFILMENTS,
  MAX_ORDER_LINES,
  MAX_ORDER_QUANTITY,
  ORDER_STATUSES,
  PART_CONDITIONS,
} from './catalog';
import { ACCEPTED_UPLOAD_MIME_TYPES, DOCUMENT_TYPES, MAX_UPLOAD_BYTES } from './documents';
import { MOBILE_PAYMENT_PURPOSES, MOBILE_PAYMENT_STATUSES, SETTLEMENT_METHODS } from './payments';
import { JOB_TYPES, RATE_KEYS, type RateKey } from './pricing';
import { PROVIDER_STATUSES, PROVIDER_TYPES } from './providers';
import { FUEL_TYPES, ISSUE_TYPES, REQUEST_STATUSES, VEHICLE_CLASSES } from './requests';

const trimmed = (min: number, max: number) => z.string().trim().min(min).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v.length ? v : null))
    .nullish();

export const latLngSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

export const placeInputSchema = z.object({
  location: latLngSchema,
  address: optionalText(200),
});

export const otpRequestSchema = z.object({
  phone: trimmed(9, 20),
});

export const otpVerifySchema = z.object({
  phone: trimmed(9, 20),
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(20),
});

export const updateMeSchema = z.object({
  fullName: trimmed(2, 80).optional(),
  email: z.email().max(120).nullish(),
});

export const pushTokenSchema = z.object({
  token: z.string().min(10).max(200),
  platform: z.enum(['ios', 'android', 'web']),
});

export const vehicleInputSchema = z.object({
  make: trimmed(1, 40),
  model: trimmed(1, 40),
  year: z.number().int().min(1960).max(2100).nullish(),
  plate: trimmed(2, 15).transform((v) => v.toUpperCase().replace(/\s+/g, ' ')),
  color: optionalText(30),
  vehicleClass: z.enum(VEHICLE_CLASSES).default('car'),
  isDefault: z.boolean().optional(),
});

const money = (max: number) => z.number().int().min(0).max(max);

export const vehicleSnapshotSchema = z.object({
  make: trimmed(1, 40),
  model: trimmed(1, 40),
  plate: trimmed(2, 15),
  color: optionalText(30),
  vehicleClass: z.enum(VEHICLE_CLASSES),
});

const requestBase = {
  pickup: placeInputSchema,
  vehicle: vehicleSnapshotSchema.nullish(),
  notes: optionalText(500),
};

export const createRequestSchema = z.discriminatedUnion('service', [
  z.object({
    service: z.literal('mechanic'),
    issue: z.enum(ISSUE_TYPES),
    /** A fixed-price job the driver chose; a breakdown repair when left out. */
    job: z.enum(JOB_TYPES).optional(),
    ...requestBase,
  }),
  z.object({
    service: z.literal('tow'),
    issue: z.enum(ISSUE_TYPES).nullish(),
    dropoff: placeInputSchema,
    ...requestBase,
  }),
  z.object({
    service: z.literal('fuel'),
    fuel: z.object({ fuelType: z.enum(FUEL_TYPES), litres: z.number().int().min(5).max(60) }),
    /** The station the driver picked. Without one the nearest available station is asked. */
    providerId: z.uuid().optional(),
    ...requestBase,
  }),
]);

export const fuelStationsQuerySchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  fuelType: z.enum(FUEL_TYPES),
  litres: z.coerce.number().int().min(5).max(60),
});

const payerPhone = z.string().trim().min(9).max(20).optional();

/** The provider's bill. Fixed-price jobs are always billed at the locked price, so the amount is only read for repairs. */
export const billSchema = z.object({
  /** For a repair, the price agreed with the driver on top of the diagnosis fee. Ignored for fixed jobs. */
  repair: z.number().int().min(0).max(50_000_000).optional(),
});

export const payRequestSchema = z.object({
  method: z.enum(SETTLEMENT_METHODS),
  /** The mobile money number to charge. Defaults to the account's phone. */
  phone: payerPhone,
});

export const retryPaymentSchema = z.object({
  phone: payerPhone,
});

export const estimateRequestSchema = z.object({
  service: z.enum(['mechanic', 'tow', 'fuel']),
  issue: z.enum(ISSUE_TYPES).nullish(),
  job: z.enum(JOB_TYPES).nullish(),
  pickup: latLngSchema,
  dropoff: latLngSchema.nullish(),
  fuel: z.object({ fuelType: z.enum(FUEL_TYPES), litres: z.number().int().min(5).max(60) }).nullish(),
});

export const cancelSchema = z.object({
  reason: optionalText(200),
});

export const rateSchema = z.object({
  score: z.number().int().min(1).max(5),
  comment: optionalText(500),
});

export const nearbyQuerySchema = z.object({
  type: z.enum(PROVIDER_TYPES),
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  radiusKm: z.coerce.number().min(1).max(100).default(15),
  q: z.string().trim().max(60).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(30),
});

/* ---------- Provider onboarding ---------- */

/** A rate set to null is removed: the business stops being offered jobs that need it. */
export const rateCardSchema = z
  .object(
    Object.fromEntries(RATE_KEYS.map((k) => [k, money(10_000_000).nullable().optional()])) as Record<
      RateKey,
      z.ZodOptional<z.ZodNullable<z.ZodNumber>>
    >,
  )
  .strict();

export const providerCreateSchema = z.object({
  type: z.enum(PROVIDER_TYPES),
  businessName: trimmed(2, 120),
  ownerName: trimmed(2, 120),
});

export const providerUpdateSchema = z
  .object({
    businessName: trimmed(2, 120),
    ownerName: trimmed(2, 120),
    description: optionalText(500),
    contactPhone: optionalText(20),
    whatsapp: optionalText(20),
    address: optionalText(200),
    location: latLngSchema,
    serviceRadiusKm: z.number().int().min(1).max(100),
    offersMobileService: z.boolean(),
    openingHours: optionalText(120),
    services: z.array(trimmed(2, 40)).max(20),
    fuelPrices: z
      .object({ petrol: z.number().int().positive().optional(), diesel: z.number().int().positive().optional() })
      .nullish(),
    fuelOutOfStock: z.array(z.enum(FUEL_TYPES)).max(FUEL_TYPES.length),
    rates: rateCardSchema,
  })
  .partial();

export const presignSchema = z.object({
  fileName: trimmed(1, 120),
  contentType: z.enum(ACCEPTED_UPLOAD_MIME_TYPES),
  sizeBytes: z.number().int().positive().max(MAX_UPLOAD_BYTES),
});

export const documentSubmitSchema = z.object({
  type: z.enum(DOCUMENT_TYPES),
  fileKey: trimmed(10, 300),
  fileName: trimmed(1, 120),
  mimeType: z.enum(ACCEPTED_UPLOAD_MIME_TYPES),
  sizeBytes: z.number().int().positive().max(MAX_UPLOAD_BYTES),
});

export const availabilitySchema = z.object({
  online: z.boolean(),
  location: latLngSchema.optional(),
});

export const locationPingSchema = latLngSchema.extend({
  heading: z.number().min(0).max(360).nullish(),
  speed: z.number().min(0).max(100).nullish(),
});

export const advanceJobSchema = z.object({
  status: z.enum(['en_route', 'arrived', 'in_progress', 'completed']),
});

/* ---------- Shop ---------- */

const catalogItemFields = {
  kind: z.enum(CATALOG_KINDS),
  category: z.enum(CATALOG_CATEGORIES),
  name: trimmed(2, 80),
  description: optionalText(500),
  brand: optionalText(40),
  condition: z.enum(PART_CONDITIONS).nullish(),
  price: z.number().int().min(100).max(50_000_000),
  stock: z.number().int().min(0).max(100_000).nullish(),
  vehicleFit: optionalText(120),
  durationMinutes: z
    .number()
    .int()
    .min(5)
    .max(7 * 24 * 60)
    .nullish(),
  fittingPrice: z.number().int().min(0).max(5_000_000).nullish(),
  photoKey: z.string().trim().min(10).max(300).nullish(),
  isActive: z.boolean().optional(),
};

const categoryMatchesKind = (v: { kind?: string; category?: string }) =>
  !v.kind || !v.category || CATEGORY_CONFIG[v.category as keyof typeof CATEGORY_CONFIG].kind === v.kind;

export const catalogItemSchema = z
  .object(catalogItemFields)
  .refine(categoryMatchesKind, { message: 'Pick a category for this kind of item', path: ['category'] });

export const catalogItemUpdateSchema = z
  .object(catalogItemFields)
  .partial()
  .refine(categoryMatchesKind, { message: 'Pick a category for this kind of item', path: ['category'] });

export const imagePresignSchema = z.object({
  fileName: trimmed(1, 120),
  contentType: z.enum(['image/jpeg', 'image/png']),
  sizeBytes: z
    .number()
    .int()
    .positive()
    .max(5 * 1024 * 1024),
});

export const shopQuerySchema = z.object({
  kind: z.enum(CATALOG_KINDS).optional(),
  category: z.enum(CATALOG_CATEGORIES).optional(),
  q: z.string().trim().max(60).optional(),
  providerId: z.uuid().optional(),
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  radiusKm: z.coerce.number().min(1).max(100).default(25),
  sort: z.enum(['distance', 'price']).default('distance'),
  limit: z.coerce.number().int().min(1).max(50).default(30),
  offset: z.coerce.number().int().min(0).max(1000).default(0),
});

export const createOrderSchema = z
  .object({
    lines: z
      .array(
        z.object({
          itemId: z.uuid(),
          quantity: z.number().int().min(1).max(MAX_ORDER_QUANTITY),
          /** Ask the business to fit the part. */
          fitting: z.boolean().optional(),
        }),
      )
      .min(1)
      .max(MAX_ORDER_LINES),
    fulfilment: z.enum(FULFILMENTS),
    payment: z.enum(SETTLEMENT_METHODS).default('cash'),
    phone: payerPhone,
    delivery: placeInputSchema.nullish(),
    vehicle: vehicleSnapshotSchema.nullish(),
    notes: optionalText(500),
  })
  .refine((v) => v.fulfilment !== 'delivery' || Boolean(v.delivery), {
    message: 'Choose where it should be delivered',
    path: ['delivery'],
  });

export const orderStatusSchema = z
  .object({
    status: z.enum(['accepted', 'ready', 'out_for_delivery', 'completed', 'declined']),
    reason: z.string().trim().max(200).nullish(),
  })
  .refine((v) => v.status !== 'declined' || Boolean(v.reason && v.reason.length >= 3), {
    message: 'Tell the customer why you cannot take the order',
    path: ['reason'],
  });

/* ---------- Billing ---------- */

export const billingPaySchema = z.object({
  amount: z.number().int().min(500).max(50_000_000),
  phone: trimmed(9, 20),
});

/* ---------- Admin ---------- */

export const staffLoginSchema = z.object({
  email: z.email(),
  password: z.string().min(8).max(200),
});

const reasonRequired = <T extends { decision: string; reason?: string | null }>(v: T, needsReason: string[]) =>
  !needsReason.includes(v.decision) || Boolean(v.reason && v.reason.trim().length >= 5);

export const documentReviewSchema = z
  .object({
    decision: z.enum(['approve', 'reject']),
    reason: z.string().trim().max(300).nullish(),
  })
  .refine((v) => reasonRequired(v, ['reject']), {
    message: 'Give the provider a reason so they know what to fix',
    path: ['reason'],
  });

export const providerDecisionSchema = z
  .object({
    decision: z.enum(['approve', 'request_changes', 'reject', 'suspend', 'reinstate']),
    reason: z.string().trim().max(500).nullish(),
  })
  .refine((v) => reasonRequired(v, ['request_changes', 'reject', 'suspend']), {
    message: 'A reason is required for this decision',
    path: ['reason'],
  });

export const adminProviderQuerySchema = z.object({
  status: z.enum(PROVIDER_STATUSES).optional(),
  type: z.enum(PROVIDER_TYPES).optional(),
  q: z.string().trim().max(60).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const adminRequestQuerySchema = z.object({
  status: z.enum(REQUEST_STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const adminOrderQuerySchema = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const adminBillingQuerySchema = z.object({
  standing: z.enum(BILLING_STANDINGS).optional(),
  q: z.string().trim().max(60).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const adminPaymentSchema = z.object({
  amount: z.number().int().min(100).max(50_000_000),
  method: z.enum(PAYMENT_METHODS),
  reference: trimmed(3, 60),
  note: optionalText(200),
});

export const adminPayoutSchema = z.object({
  amount: z.number().int().min(100).max(50_000_000),
  method: z.enum(PAYMENT_METHODS),
  reference: trimmed(3, 60),
  note: optionalText(200),
});

export const adminMobilePaymentQuerySchema = z.object({
  status: z.enum(MOBILE_PAYMENT_STATUSES).optional(),
  purpose: z.enum(MOBILE_PAYMENT_PURPOSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const adminRefundSchema = z.object({
  reference: trimmed(3, 60),
});

export const adminPaymentDecisionSchema = z
  .object({
    decision: z.enum(['confirm', 'fail']),
    note: z.string().trim().max(200).nullish(),
  })
  .refine((v) => v.decision !== 'fail' || Boolean(v.note && v.note.length >= 3), {
    message: 'Say why the payment could not be matched',
    path: ['note'],
  });

export type CreateRequestInput = z.infer<typeof createRequestSchema>;
export type EstimateRequestInput = z.infer<typeof estimateRequestSchema>;
export type ProviderCreateInput = z.infer<typeof providerCreateSchema>;
export type ProviderUpdateInput = z.infer<typeof providerUpdateSchema>;
export type DocumentSubmitInput = z.infer<typeof documentSubmitSchema>;
export type VehicleInput = z.input<typeof vehicleInputSchema>;
export type NearbyQuery = z.infer<typeof nearbyQuerySchema>;
export type CatalogItemInput = z.infer<typeof catalogItemSchema>;
export type CatalogItemUpdateInput = z.infer<typeof catalogItemUpdateSchema>;
export type ShopQuery = z.infer<typeof shopQuerySchema>;
export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type OrderStatusInput = z.infer<typeof orderStatusSchema>;
export type AdminPaymentInput = z.infer<typeof adminPaymentSchema>;
export type AdminPayoutInput = z.infer<typeof adminPayoutSchema>;
export type FuelStationsQuery = z.infer<typeof fuelStationsQuerySchema>;
export type PayRequestInput = z.infer<typeof payRequestSchema>;
