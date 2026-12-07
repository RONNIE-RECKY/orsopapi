import type { DocumentStatus, DocumentType, UploadMimeType } from './documents';
import type { LatLng } from './geo';
import type { Estimate } from './pricing';
import type { ProviderStatus, ProviderType } from './providers';
import type { FuelType, IssueType, OfferStatus, RequestStatus, ServiceKind, VehicleClass } from './requests';

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  /** Seconds until the access token expires. */
  expiresIn: number;
}

export interface UserDTO {
  id: string;
  phone: string;
  fullName: string | null;
  email: string | null;
  createdAt: string;
}

export interface SessionDTO extends AuthTokens {
  user: UserDTO;
  isNewUser: boolean;
}

export interface VehicleDTO {
  id: string;
  make: string;
  model: string;
  year: number | null;
  plate: string;
  color: string | null;
  vehicleClass: VehicleClass;
  isDefault: boolean;
}

export interface VehicleSnapshot {
  make: string;
  model: string;
  plate: string;
  color?: string | null;
  vehicleClass: VehicleClass;
}

export interface ProviderSummaryDTO {
  id: string;
  type: ProviderType;
  businessName: string;
  contactPhone: string | null;
  whatsapp: string | null;
  photoUrl: string | null;
  ratingAvg: number;
  ratingCount: number;
  jobsCompleted: number;
  verified: boolean;
}

export interface PlaceDTO extends ProviderSummaryDTO {
  description: string | null;
  address: string | null;
  location: LatLng;
  distanceM: number;
  openingHours: string | null;
  services: string[];
  isOnline: boolean;
  offersMobileService: boolean;
  fuelPrices: Partial<Record<FuelType, number>> | null;
}

export interface ReviewDTO {
  id: string;
  score: number;
  comment: string | null;
  authorName: string;
  createdAt: string;
}

export interface PlaceDetailDTO extends PlaceDTO {
  reviews: ReviewDTO[];
}

export interface ProviderDocumentDTO {
  id: string;
  type: DocumentType;
  status: DocumentStatus;
  fileName: string;
  mimeType: UploadMimeType;
  sizeBytes: number;
  rejectionReason: string | null;
  createdAt: string;
  reviewedAt: string | null;
  url?: string;
}

export interface RequirementDTO {
  type: DocumentType;
  required: boolean;
  status: DocumentStatus | 'missing';
  rejectionReason: string | null;
}

export interface ProviderProfileDTO {
  id: string;
  type: ProviderType;
  status: ProviderStatus;
  statusReason: string | null;
  businessName: string;
  ownerName: string;
  description: string | null;
  contactPhone: string | null;
  whatsapp: string | null;
  address: string | null;
  location: LatLng | null;
  serviceRadiusKm: number;
  offersMobileService: boolean;
  openingHours: string | null;
  services: string[];
  fuelPrices: Partial<Record<FuelType, number>> | null;
  isOnline: boolean;
  ratingAvg: number;
  ratingCount: number;
  jobsCompleted: number;
  submittedAt: string | null;
  reviewedAt: string | null;
  createdAt: string;
  documents: ProviderDocumentDTO[];
  requirements: RequirementDTO[];
  canSubmit: boolean;
}

export interface RequestEventDTO {
  status: RequestStatus;
  at: string;
  note: string | null;
}

export interface RequestPlace {
  location: LatLng;
  address: string | null;
}

export interface FuelOrder {
  fuelType: FuelType;
  litres: number;
}

export interface ServiceRequestDTO {
  id: string;
  code: string;
  service: ServiceKind;
  issue: IssueType | null;
  status: RequestStatus;
  notes: string | null;
  vehicle: VehicleSnapshot | null;
  pickup: RequestPlace;
  dropoff: RequestPlace | null;
  fuel: FuelOrder | null;
  estimate: Estimate | null;
  finalAmount: number | null;
  currency: string;
  createdAt: string;
  acceptedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  provider: (ProviderSummaryDTO & { location: LatLng | null }) | null;
  customer: { name: string | null; phone: string; location: LatLng | null } | null;
  events: RequestEventDTO[];
  rating: { score: number; comment: string | null } | null;
}

export interface OfferDTO {
  id: string;
  status: OfferStatus;
  distanceM: number;
  expiresAt: string;
  request: Pick<
    ServiceRequestDTO,
    'id' | 'code' | 'service' | 'issue' | 'notes' | 'vehicle' | 'pickup' | 'dropoff' | 'fuel' | 'estimate'
  >;
}

export interface ProviderStatsDTO {
  currency: string;
  earningsToday: number;
  earningsWeek: number;
  jobsToday: number;
  jobsCompleted: number;
  ratingAvg: number;
  ratingCount: number;
  acceptanceRate: number | null;
}

export interface PresignedUploadDTO {
  key: string;
  uploadUrl: string;
  method: 'PUT';
  headers: Record<string, string>;
  expiresIn: number;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

/* ---------- Admin console ---------- */

export type StaffRole = 'reviewer' | 'admin';

export interface StaffDTO {
  id: string;
  email: string;
  name: string;
  role: StaffRole;
}

export interface StaffSessionDTO extends AuthTokens {
  staff: StaffDTO;
}

export interface AdminProviderRowDTO {
  id: string;
  type: ProviderType;
  status: ProviderStatus;
  businessName: string;
  ownerName: string;
  ownerPhone: string;
  address: string | null;
  submittedAt: string | null;
  createdAt: string;
  documentsPending: number;
  documentsTotal: number;
}

export interface AuditEntryDTO {
  id: string;
  action: string;
  actorName: string;
  note: string | null;
  /** Set for document reviews. */
  documentType: DocumentType | null;
  createdAt: string;
}

export interface AdminProviderDetailDTO extends ProviderProfileDTO {
  ownerPhone: string;
  ownerId: string;
  audit: AuditEntryDTO[];
}

export interface AdminRequestRowDTO {
  id: string;
  code: string;
  service: ServiceKind;
  status: RequestStatus;
  customerPhone: string;
  providerName: string | null;
  pickupAddress: string | null;
  estimate: number | null;
  finalAmount: number | null;
  createdAt: string;
}

export interface AdminStatsDTO {
  pendingReviews: number;
  approvedProviders: number;
  providersOnline: number;
  activeRequests: number;
  completedToday: number;
  customers: number;
  providersByType: Record<ProviderType, number>;
}
