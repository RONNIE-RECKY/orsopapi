import type { ProviderType } from './providers';

export const SERVICE_KINDS = ['mechanic', 'tow', 'fuel'] as const;
export type ServiceKind = (typeof SERVICE_KINDS)[number];

export const ISSUE_TYPES = [
  'wont_start',
  'flat_battery',
  'flat_tyre',
  'electrical',
  'overheating',
  'strange_noise',
  'accident',
  'other',
] as const;
export type IssueType = (typeof ISSUE_TYPES)[number];

export const FUEL_TYPES = ['petrol', 'diesel'] as const;
export type FuelType = (typeof FUEL_TYPES)[number];

export const FUEL_TYPE_LABEL: Record<FuelType, string> = { petrol: 'Petrol', diesel: 'Diesel' };

export const VEHICLE_CLASSES = ['car', 'suv', 'van', 'truck', 'motorcycle'] as const;
export type VehicleClass = (typeof VEHICLE_CLASSES)[number];

export const REQUEST_STATUSES = [
  'searching',
  'accepted',
  'en_route',
  'arrived',
  'in_progress',
  'completed',
  'cancelled',
  'expired',
] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const ACTIVE_REQUEST_STATUSES: RequestStatus[] = ['searching', 'accepted', 'en_route', 'arrived', 'in_progress'];

/** Statuses in which a provider is committed to a job and cannot take another. */
export const ASSIGNED_REQUEST_STATUSES: RequestStatus[] = ['accepted', 'en_route', 'arrived', 'in_progress'];

export const TERMINAL_REQUEST_STATUSES: RequestStatus[] = ['completed', 'cancelled', 'expired'];

export const OFFER_STATUSES = ['pending', 'accepted', 'declined', 'expired', 'withdrawn', 'cancelled'] as const;
export type OfferStatus = (typeof OFFER_STATUSES)[number];

export interface ServiceKindConfig {
  label: string;
  tagline: string;
  /** MaterialCommunityIcons glyph. */
  icon: string;
}

export const SERVICE_KIND_CONFIG: Record<ServiceKind, ServiceKindConfig> = {
  mechanic: { label: 'Mechanic', tagline: 'Breakdown help where you are', icon: 'car-wrench' },
  tow: { label: 'Tow truck', tagline: 'Move your car to safety', icon: 'tow-truck' },
  fuel: { label: 'Fuel delivery', tagline: 'Out of fuel? We’ll bring it', icon: 'gas-station' },
};

export const ISSUE_LABEL: Record<IssueType, string> = {
  wont_start: 'Won’t start',
  flat_battery: 'Flat battery',
  flat_tyre: 'Flat tyre',
  electrical: 'Electrical fault',
  overheating: 'Overheating',
  strange_noise: 'Strange noise',
  accident: 'Accident',
  other: 'Something else',
};

export const VEHICLE_CLASS_LABEL: Record<VehicleClass, string> = {
  car: 'Saloon / hatchback',
  suv: 'SUV / pickup',
  van: 'Van / minibus',
  truck: 'Truck',
  motorcycle: 'Motorcycle',
};

/**
 * Which provider types are offered a job. Order does not matter: candidates are
 * ranked by distance across all matching types.
 */
export function providerTypesForRequest(service: ServiceKind, issue?: IssueType | null): ProviderType[] {
  switch (service) {
    case 'tow':
      return ['tow_operator'];
    case 'fuel':
      return ['fuel_station'];
    case 'mechanic':
      if (issue === 'flat_tyre') return ['tyre_service', 'mechanic'];
      if (issue === 'flat_battery' || issue === 'electrical') return ['auto_electrician', 'mechanic'];
      if (issue === 'wont_start') return ['mechanic', 'auto_electrician'];
      if (issue === 'accident') return ['mechanic', 'tow_operator'];
      return ['mechanic'];
  }
}

const PROVIDER_NEXT_STATUS: Partial<Record<RequestStatus, RequestStatus>> = {
  accepted: 'en_route',
  en_route: 'arrived',
  arrived: 'in_progress',
  in_progress: 'completed',
};

export function nextProviderStatus(status: RequestStatus): RequestStatus | null {
  return PROVIDER_NEXT_STATUS[status] ?? null;
}

export function canProviderAdvance(from: RequestStatus, to: RequestStatus): boolean {
  return PROVIDER_NEXT_STATUS[from] === to;
}

export function canCustomerCancel(status: RequestStatus): boolean {
  return status === 'searching' || status === 'accepted' || status === 'en_route';
}

export function canProviderCancel(status: RequestStatus): boolean {
  return status === 'accepted' || status === 'en_route' || status === 'arrived';
}

export function isActiveRequest(status: RequestStatus): boolean {
  return ACTIVE_REQUEST_STATUSES.includes(status);
}

/** `chosen` is true when the driver picked the provider themselves, as with fuel from a station. */
export function customerStatusLabel(status: RequestStatus, service: ServiceKind, chosen = false): string {
  switch (status) {
    case 'searching':
      return chosen ? 'Waiting for confirmation' : 'Finding someone nearby';
    case 'accepted':
      return 'Help is confirmed';
    case 'en_route':
      return 'On the way to you';
    case 'arrived':
      return 'Arrived at your location';
    case 'in_progress':
      if (service === 'tow') return 'Towing your vehicle';
      if (service === 'fuel') return 'Refuelling';
      return 'Working on your vehicle';
    case 'completed':
      return 'Completed';
    case 'cancelled':
      return 'Cancelled';
    case 'expired':
      return chosen ? 'Order not taken' : 'No one was available';
  }
}

/** Status wording from the provider's side of the job. */
export function providerStatusLabel(status: RequestStatus, service: ServiceKind): string {
  switch (status) {
    case 'searching':
      return 'Waiting for a provider';
    case 'accepted':
      return 'Head to the customer';
    case 'en_route':
      return 'On the way to the customer';
    case 'arrived':
      return 'With the customer';
    case 'in_progress':
      if (service === 'tow') return 'Towing to drop-off';
      if (service === 'fuel') return 'Refuelling';
      return 'Job in progress';
    case 'completed':
      return 'Completed';
    case 'cancelled':
      return 'Cancelled';
    case 'expired':
      return 'Expired';
  }
}

export function providerActionLabel(status: RequestStatus, service: ServiceKind): string | null {
  switch (status) {
    case 'accepted':
      return 'Start trip';
    case 'en_route':
      return 'I’ve arrived';
    case 'arrived':
      return service === 'tow' ? 'Start towing' : 'Start job';
    case 'in_progress':
      return 'Complete job';
    default:
      return null;
  }
}
