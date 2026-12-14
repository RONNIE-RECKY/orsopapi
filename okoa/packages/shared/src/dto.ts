import type { BillingStanding, ChargeKind, PaymentMethod, PaymentStatus } from './billing';
import type { CatalogCategory, CatalogKind, Fulfilment, OrderStatus, PartCondition } from './catalog';
import type { DocumentStatus, DocumentType, UploadMimeType } from './documents';
import type { LatLng } from './geo';
import type { MobilePaymentPurpose, MobilePaymentStatus, SettlementMethod } from './payments';
import type { FuelPrices, JobType, PriceGuide, PricingMode, Quote, QuoteLine, RateCard } from './pricing';
import type { ProviderStatus, ProviderType } from './providers';
import type { FuelType, IssueType, OfferStatus, RequestStatus, ServiceKind, VehicleClass } from './requests';

export interface AccessGrant {
  accessToken: string;
  /** Seconds until the access token expires. */
  expiresIn: number;
}

export interface AuthTokens extends AccessGrant {
  refreshToken: string;
}

/** A device signed in to an account. Revoking one signs that device out within seconds. */
export interface DeviceSessionDTO {
  id: string;
  device: string;
  signedInAt: string;
  lastActiveAt: string;
  current: boolean;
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
  fuelPrices: FuelPrices | null;
  fuelOutOfStock: FuelType[];
  /** The business's own prices for fixed-price jobs. */
  rates: RateCard;
  /** Number of active items in the business's shop. */
  catalogCount: number;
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
  fuelPrices: FuelPrices | null;
  /** Fuels the station has priced but cannot sell right now. */
  fuelOutOfStock: FuelType[];
  rates: RateCard;
  /** Jobs the business will be offered with its current prices. */
  pricedJobs: JobType[];
  isOnline: boolean;
  /** Set once approved: the end of the free trial. */
  trialEndsAt: string | null;
  /** True when an unpaid balance is past the grace period and work is paused. */
  billingOverdue: boolean;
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

export interface MobilePaymentDTO {
  id: string;
  reference: string;
  purpose: MobilePaymentPurpose;
  amount: number;
  currency: string;
  status: MobilePaymentStatus;
  phone: string;
  /** Why the payment did not go through, in words the payer can act on. */
  failureReason: string | null;
  createdAt: string;
  completedAt: string | null;
}

/** What the driver owes the provider for the job, once the provider has sent it. */
export interface BillDTO {
  amount: number;
  /** What the amount is made of: the fixed price's lines, or the diagnosis fee and the repair. */
  lines: QuoteLine[];
  sentAt: string;
  /** How the driver chose to pay, or how it was paid. */
  method: SettlementMethod | null;
  paidAt: string | null;
  /** The latest in-app payment attempt. */
  payment: MobilePaymentDTO | null;
}

export interface ServiceRequestDTO {
  id: string;
  code: string;
  service: ServiceKind;
  issue: IssueType | null;
  job: JobType;
  pricingMode: PricingMode;
  status: RequestStatus;
  notes: string | null;
  vehicle: VehicleSnapshot | null;
  pickup: RequestPlace;
  dropoff: RequestPlace | null;
  fuel: FuelOrder | null;
  /** Price range shown when the request was made. */
  estimate: PriceGuide | null;
  /** The assigned provider's price, locked when they accepted. */
  quote: Quote | null;
  /** What the customer paid the provider, recorded at completion. */
  finalAmount: number | null;
  /** The platform fee charged to the provider. Only shown to the provider. */
  serviceFee: number | null;
  /** The station or business the driver picked, while it has not accepted yet. */
  requestedProvider: { id: string; businessName: string } | null;
  /** Okoa's fee to the driver for a breakdown, charged when a mechanic is paired. */
  customerFee: { amount: number; payment: MobilePaymentDTO | null } | null;
  bill: BillDTO | null;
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
  /** This provider's price for the job, from their own rates. */
  quote: Quote;
  /** Okoa's fee to the provider, charged on accepting. 0 when the fee is taken at completion instead. */
  pairingFee: number;
  request: Pick<
    ServiceRequestDTO,
    'id' | 'code' | 'service' | 'issue' | 'job' | 'pricingMode' | 'notes' | 'vehicle' | 'pickup' | 'dropoff' | 'fuel'
  >;
}

export interface NearbyAvailabilityDTO {
  /** Providers online right now who could take the job. */
  online: number;
  nearestM: number | null;
}

export interface EstimateDTO extends PriceGuide {
  nearby: NearbyAvailabilityDTO;
  /** Okoa's fee to the driver, charged when a provider is paired. 0 for fixed-price jobs. */
  customerFee: number;
}

export interface FuelStationOptionDTO {
  provider: ProviderSummaryDTO & { address: string | null; location: LatLng; openingHours: string | null };
  distanceM: number;
  isOnline: boolean;
  pricePerLitre: number | null;
  inStock: boolean;
  /** The full price for the litres asked for, delivered. Null when the station cannot take the order. */
  quote: Quote | null;
  deliveryRadiusKm: number;
  available: boolean;
  /** Why the station cannot be chosen right now. */
  unavailableReason: string | null;
}

export interface ProviderStatsDTO {
  currency: string;
  earningsToday: number;
  earningsWeek: number;
  jobsToday: number;
  openOrders: number;
  jobsCompleted: number;
  ratingAvg: number;
  ratingCount: number;
  acceptanceRate: number | null;
}

/* ---------- Shop ---------- */

export interface CatalogItemDTO {
  id: string;
  kind: CatalogKind;
  category: CatalogCategory;
  name: string;
  description: string | null;
  brand: string | null;
  condition: PartCondition | null;
  price: number;
  currency: string;
  /** Null when the business does not track stock. */
  stock: number | null;
  inStock: boolean;
  vehicleFit: string | null;
  durationMinutes: number | null;
  /** What the business charges to fit one, when it offers fitting. Parts only. */
  fittingPrice: number | null;
  photoUrl: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ShopProviderDTO extends ProviderSummaryDTO {
  address: string | null;
  location: LatLng;
  /** From the position in the query; null when none was sent. */
  distanceM: number | null;
  openingHours: string | null;
  /** Null when the business only offers collection. */
  deliveryFee: number | null;
  deliveryRadiusKm: number;
}

export interface ShopItemDTO extends Omit<CatalogItemDTO, 'isActive' | 'createdAt' | 'updatedAt'> {
  provider: ShopProviderDTO;
}

export interface OrderLineDTO {
  itemId: string;
  name: string;
  kind: CatalogKind;
  unitPrice: number;
  quantity: number;
  /** Fitting price per unit when the driver asked the business to fit it. */
  fitting: number | null;
  total: number;
}

export interface OrderDTO {
  id: string;
  code: string;
  status: OrderStatus;
  fulfilment: Fulfilment;
  lines: OrderLineDTO[];
  subtotal: number;
  deliveryFee: number;
  total: number;
  currency: string;
  notes: string | null;
  delivery: RequestPlace | null;
  vehicle: VehicleSnapshot | null;
  provider: ProviderSummaryDTO & { address: string | null; location: LatLng | null };
  /** Shown to the business once it has the order. */
  customer: { name: string | null; phone: string } | null;
  /** Only shown to the business. */
  serviceFee: number | null;
  paymentMethod: SettlementMethod;
  paidAt: string | null;
  /** The latest in-app payment attempt, for orders paid with mobile money. */
  payment: MobilePaymentDTO | null;
  /** Why the order was declined or cancelled. */
  reason: string | null;
  createdAt: string;
  acceptedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
}

/* ---------- Billing ---------- */

export interface BillingPlanDTO {
  currency: string;
  monthlyFee: number;
  serviceFeePercent: number;
  orderFeePercent: number;
  /** Flat fee to the partner when paired with a breakdown, in place of the percentage. */
  pairingFee: number;
  /** Flat fee to the driver when paired with a breakdown. */
  customerServiceFee: number;
  trialDays: number;
  graceDays: number;
}

export interface ChargeDTO {
  id: string;
  kind: ChargeKind;
  amount: number;
  currency: string;
  description: string;
  /** Request or order code the charge relates to. */
  reference: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  createdAt: string;
}

export interface PaymentDTO {
  id: string;
  amount: number;
  currency: string;
  method: PaymentMethod;
  status: PaymentStatus;
  reference: string;
  phone: string | null;
  note: string | null;
  createdAt: string;
  confirmedAt: string | null;
}

export interface PaymentInstructionsDTO {
  /**
   * sandbox: test payments that move no money. manual: pay the merchant code and
   * wait for finance to match it. mobile_money: an approval prompt on the phone.
   */
  mode: 'sandbox' | 'manual' | 'mobile_money';
  merchantCode: string | null;
  /** Quote this when paying so the team can match the payment. */
  accountReference: string;
}

export interface BillingSummaryDTO {
  plan: BillingPlanDTO;
  standing: BillingStanding;
  /** Positive when the business owes Okoa, negative when Okoa owes the business. */
  balance: number;
  /** Paid to the business by drivers in the app this month. */
  collectedThisMonth: number;
  trialEndsAt: string | null;
  nextRenewalAt: string | null;
  /** Pay by this date to keep receiving work. */
  payBy: string | null;
  feesThisMonth: number;
  charges: ChargeDTO[];
  payments: PaymentDTO[];
  instructions: PaymentInstructionsDTO;
}

export interface BillingPayResultDTO {
  billing: BillingSummaryDTO;
  /** The approval request sent to the partner's phone. Null when payments are matched by hand. */
  payment: MobilePaymentDTO | null;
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

/** The console keeps its refresh token in an httpOnly cookie, so only the access token is in the body. */
export interface StaffSessionDTO extends AccessGrant {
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
  billing: BillingSummaryDTO | null;
}

export interface AdminRequestRowDTO {
  id: string;
  code: string;
  service: ServiceKind;
  job: JobType;
  pricingMode: PricingMode;
  status: RequestStatus;
  customerPhone: string;
  providerName: string | null;
  pickupAddress: string | null;
  /** The locked price, or the low end of the estimate before anyone accepted. */
  price: number | null;
  finalAmount: number | null;
  serviceFee: number | null;
  createdAt: string;
}

export interface AdminOrderRowDTO {
  id: string;
  code: string;
  status: OrderStatus;
  fulfilment: Fulfilment;
  customerPhone: string;
  providerName: string;
  summary: string;
  total: number;
  serviceFee: number | null;
  paymentMethod: SettlementMethod;
  paidAt: string | null;
  createdAt: string;
}

export interface AdminBillingRowDTO {
  providerId: string;
  businessName: string;
  type: ProviderType;
  ownerPhone: string;
  standing: BillingStanding;
  balance: number;
  trialEndsAt: string | null;
  nextRenewalAt: string | null;
  lastPaymentAt: string | null;
  pendingPayments: number;
}

export interface PayoutDueDTO {
  providerId: string;
  businessName: string;
  amount: number;
  payoutPhone: string | null;
}

export interface AdminMobilePaymentRowDTO extends MobilePaymentDTO {
  payerName: string | null;
  /** Code of the request or order the payment is for. */
  subjectCode: string | null;
  businessName: string | null;
}

export interface AdminBillingOverviewDTO {
  currency: string;
  outstanding: number;
  /** Collected in the app and not yet paid out, net of fees. */
  owedToPartners: number;
  payoutsDue: PayoutDueDTO[];
  refundsDue: number;
  collectedThisMonth: number;
  feesThisMonth: number;
  subscriptionsThisMonth: number;
  overdueProviders: number;
  pendingPayments: (PaymentDTO & { providerId: string; businessName: string })[];
}

export interface LiveProviderDTO {
  id: string;
  businessName: string;
  type: ProviderType;
  state: 'available' | 'on_job';
  location: LatLng;
  lastSeenAt: string | null;
  jobCode: string | null;
}

export interface LiveRequestDTO {
  id: string;
  code: string;
  service: ServiceKind;
  job: JobType;
  status: RequestStatus;
  pickup: LatLng;
  pickupAddress: string | null;
  dropoff: LatLng | null;
  customerLocation: LatLng | null;
  providerId: string | null;
  providerName: string | null;
  createdAt: string;
}

export interface LiveMapDTO {
  providers: LiveProviderDTO[];
  requests: LiveRequestDTO[];
  generatedAt: string;
}

export interface AdminStatsDTO {
  pendingReviews: number;
  approvedProviders: number;
  providersOnline: number;
  activeRequests: number;
  completedToday: number;
  customers: number;
  openOrders: number;
  feesThisMonth: number;
  outstandingBalance: number;
  providersByType: Record<ProviderType, number>;
}
