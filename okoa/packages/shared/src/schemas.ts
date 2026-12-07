import { z } from 'zod';
import { ACCEPTED_UPLOAD_MIME_TYPES, DOCUMENT_TYPES, MAX_UPLOAD_BYTES } from './documents';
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

const vehicleSnapshotSchema = z.object({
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
  z.object({ service: z.literal('mechanic'), issue: z.enum(ISSUE_TYPES), ...requestBase }),
  z.object({
    service: z.literal('tow'),
    issue: z.enum(ISSUE_TYPES).nullish(),
    dropoff: placeInputSchema,
    ...requestBase,
  }),
  z.object({
    service: z.literal('fuel'),
    fuel: z.object({ fuelType: z.enum(FUEL_TYPES), litres: z.number().int().min(5).max(60) }),
    ...requestBase,
  }),
]);

export const estimateRequestSchema = z.object({
  service: z.enum(['mechanic', 'tow', 'fuel']),
  issue: z.enum(ISSUE_TYPES).nullish(),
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
  finalAmount: z.number().int().min(0).max(50_000_000).optional(),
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

export type CreateRequestInput = z.infer<typeof createRequestSchema>;
export type EstimateRequestInput = z.infer<typeof estimateRequestSchema>;
export type ProviderCreateInput = z.infer<typeof providerCreateSchema>;
export type ProviderUpdateInput = z.infer<typeof providerUpdateSchema>;
export type DocumentSubmitInput = z.infer<typeof documentSubmitSchema>;
export type VehicleInput = z.input<typeof vehicleInputSchema>;
export type NearbyQuery = z.infer<typeof nearbyQuerySchema>;
