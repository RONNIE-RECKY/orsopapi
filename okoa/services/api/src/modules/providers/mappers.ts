import {
  jobsPricedBy,
  PROVIDER_RATE_KEYS,
  PROVIDER_TYPE_CONFIG,
  type RateCard,
  type DocumentType,
  type ProviderDocumentDTO,
  type ProviderProfileDTO,
  type ProviderSummaryDTO,
  type RequirementDTO,
  type UploadMimeType,
} from '@okoa/shared';
import type { Provider, ProviderDocument } from '../../db/schema';
import type { Storage } from '../../lib/storage';

export async function photoUrl(storage: Storage, provider: Pick<Provider, 'photoKey'>) {
  return provider.photoKey ? storage.signedGetUrl(provider.photoKey, 60 * 60) : null;
}

export function toProviderSummary(p: Provider, photo: string | null): ProviderSummaryDTO {
  return {
    id: p.id,
    type: p.type,
    businessName: p.businessName,
    contactPhone: p.contactPhone,
    whatsapp: p.whatsapp,
    photoUrl: photo,
    ratingAvg: Number(p.ratingAvg),
    ratingCount: p.ratingCount,
    jobsCompleted: p.jobsCompleted,
    verified: p.status === 'approved',
  };
}

/** Only the prices that apply to this kind of business, with unset ones dropped. */
export function ratesOf(p: Pick<Provider, 'type' | 'rates'>): RateCard {
  const rates: RateCard = {};
  for (const key of PROVIDER_RATE_KEYS[p.type]) {
    const value = p.rates?.[key];
    if (typeof value === 'number' && value > 0) rates[key] = value;
  }
  return rates;
}

export function toDocumentDTO(d: ProviderDocument, url?: string): ProviderDocumentDTO {
  return {
    id: d.id,
    type: d.type,
    status: d.status,
    fileName: d.fileName,
    mimeType: d.mimeType as UploadMimeType,
    sizeBytes: d.sizeBytes,
    rejectionReason: d.rejectionReason,
    createdAt: d.createdAt.toISOString(),
    reviewedAt: d.reviewedAt?.toISOString() ?? null,
    ...(url ? { url } : {}),
  };
}

/** Latest non-superseded document of each type, newest first. */
export function currentDocuments(docs: ProviderDocument[]) {
  const byType = new Map<DocumentType, ProviderDocument>();
  for (const d of [...docs].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())) {
    if (d.status !== 'superseded' && !byType.has(d.type)) byType.set(d.type, d);
  }
  return byType;
}

export function requirementsFor(p: Provider, docs: ProviderDocument[]): RequirementDTO[] {
  const config = PROVIDER_TYPE_CONFIG[p.type];
  const current = currentDocuments(docs);
  const row = (type: DocumentType, required: boolean): RequirementDTO => {
    const doc = current.get(type);
    return {
      type,
      required,
      status: doc?.status ?? 'missing',
      rejectionReason: doc?.status === 'rejected' ? doc.rejectionReason : null,
    };
  };
  return [...config.requiredDocuments.map((t) => row(t, true)), ...config.optionalDocuments.map((t) => row(t, false))];
}

export function canSubmit(p: Provider, requirements: RequirementDTO[]) {
  if (p.status !== 'draft' && p.status !== 'changes_requested') return false;
  if (!p.location) return false;
  return requirements.every((r) => !r.required || r.status === 'pending' || r.status === 'approved');
}

export async function toProfileDTO(
  p: Provider,
  docs: ProviderDocument[],
  storage: Storage,
): Promise<ProviderProfileDTO> {
  const current = [...currentDocuments(docs).values()];
  const documents = await Promise.all(
    current.map(async (d) => toDocumentDTO(d, await storage.signedGetUrl(d.fileKey))),
  );
  const requirements = requirementsFor(p, docs);
  return {
    id: p.id,
    type: p.type,
    status: p.status,
    statusReason: p.statusReason,
    businessName: p.businessName,
    ownerName: p.ownerName,
    description: p.description,
    contactPhone: p.contactPhone,
    whatsapp: p.whatsapp,
    address: p.address,
    location: p.location,
    serviceRadiusKm: p.serviceRadiusKm,
    offersMobileService: p.offersMobileService,
    openingHours: p.openingHours,
    services: p.services,
    fuelPrices: p.fuelPrices ?? null,
    fuelOutOfStock: p.fuelOutOfStock,
    rates: ratesOf(p),
    pricedJobs: jobsPricedBy(p.type, ratesOf(p), p.fuelPrices ?? null),
    isOnline: p.isOnline,
    trialEndsAt: p.trialEndsAt?.toISOString() ?? null,
    billingOverdue: Boolean(p.billingOverdueSince),
    ratingAvg: Number(p.ratingAvg),
    ratingCount: p.ratingCount,
    jobsCompleted: p.jobsCompleted,
    submittedAt: p.submittedAt?.toISOString() ?? null,
    reviewedAt: p.reviewedAt?.toISOString() ?? null,
    createdAt: p.createdAt.toISOString(),
    documents,
    requirements,
    canSubmit: canSubmit(p, requirements),
  };
}
