import type { DocumentType } from './documents';

export const PROVIDER_TYPES = [
  'mechanic',
  'tow_operator',
  'fuel_station',
  'spare_parts',
  'tyre_service',
  'auto_electrician',
  'car_wash',
] as const;

export type ProviderType = (typeof PROVIDER_TYPES)[number];

export const PROVIDER_STATUSES = [
  'draft',
  'pending_review',
  'changes_requested',
  'approved',
  'rejected',
  'suspended',
] as const;

export type ProviderStatus = (typeof PROVIDER_STATUSES)[number];

export interface ProviderTypeConfig {
  label: string;
  plural: string;
  description: string;
  /** MaterialCommunityIcons glyph. */
  icon: string;
  /** Whether this kind of business can receive live dispatch jobs. */
  dispatchable: boolean;
  requiredDocuments: DocumentType[];
  optionalDocuments: DocumentType[];
  suggestedServices: string[];
}

const IDENTITY: DocumentType[] = ['national_id', 'owner_photo'];

export const PROVIDER_TYPE_CONFIG: Record<ProviderType, ProviderTypeConfig> = {
  mechanic: {
    label: 'Mechanic / Garage',
    plural: 'Mechanics & garages',
    description: 'Roadside repairs, diagnostics and workshop servicing.',
    icon: 'wrench',
    dispatchable: true,
    requiredDocuments: [...IDENTITY, 'trading_licence', 'premises_photo'],
    optionalDocuments: ['trade_certificate', 'business_registration', 'tin_certificate'],
    suggestedServices: [
      'Diagnostics',
      'Engine repair',
      'Brakes',
      'Suspension',
      'Gearbox',
      'Servicing',
      'Bodywork',
      'AC repair',
    ],
  },
  tow_operator: {
    label: 'Tow truck',
    plural: 'Tow trucks',
    description: 'Breakdown recovery and vehicle towing.',
    icon: 'tow-truck',
    dispatchable: true,
    requiredDocuments: [...IDENTITY, 'driving_permit', 'vehicle_logbook', 'vehicle_insurance', 'vehicle_photo'],
    optionalDocuments: ['trading_licence', 'business_registration', 'tin_certificate'],
    suggestedServices: ['Flatbed', 'Wheel-lift', 'Motorcycle recovery', 'Heavy vehicles', 'Accident recovery'],
  },
  fuel_station: {
    label: 'Fuel station',
    plural: 'Fuel stations',
    description: 'Fuel sales and emergency fuel delivery.',
    icon: 'gas-station',
    dispatchable: true,
    requiredDocuments: [...IDENTITY, 'trading_licence', 'petroleum_licence', 'premises_photo'],
    optionalDocuments: ['business_registration', 'tin_certificate'],
    suggestedServices: ['Petrol', 'Diesel', 'Fuel delivery', 'Tyre pressure', 'Car wash', 'Shop'],
  },
  spare_parts: {
    label: 'Spare parts dealer',
    plural: 'Spare parts dealers',
    description: 'New and used parts for cars, trucks and motorcycles.',
    icon: 'cog',
    dispatchable: false,
    requiredDocuments: [...IDENTITY, 'trading_licence', 'premises_photo'],
    optionalDocuments: ['business_registration', 'tin_certificate'],
    suggestedServices: ['Genuine parts', 'Used parts', 'Batteries', 'Tyres', 'Lubricants', 'Body parts', 'Delivery'],
  },
  tyre_service: {
    label: 'Tyre service',
    plural: 'Tyre services',
    description: 'Puncture repair, wheel change and balancing.',
    icon: 'tire',
    dispatchable: true,
    requiredDocuments: [...IDENTITY, 'trading_licence'],
    optionalDocuments: ['premises_photo'],
    suggestedServices: ['Puncture repair', 'Wheel change', 'Balancing', 'Alignment', 'New tyres'],
  },
  auto_electrician: {
    label: 'Auto electrician',
    plural: 'Auto electricians',
    description: 'Batteries, jump starts, wiring and starter problems.',
    icon: 'car-battery',
    dispatchable: true,
    requiredDocuments: [...IDENTITY, 'trading_licence'],
    optionalDocuments: ['trade_certificate', 'premises_photo'],
    suggestedServices: ['Jump start', 'Battery replacement', 'Alternator', 'Starter motor', 'Wiring', 'Lights'],
  },
  car_wash: {
    label: 'Car wash',
    plural: 'Washing bays',
    description: 'Car washing, valeting and detailing.',
    icon: 'car-wash',
    dispatchable: false,
    requiredDocuments: [...IDENTITY, 'trading_licence', 'premises_photo'],
    optionalDocuments: ['business_registration', 'tin_certificate'],
    suggestedServices: ['Body wash', 'Full wash', 'Engine wash', 'Interior cleaning', 'Waxing', 'Mobile wash'],
  },
};

export const PROVIDER_STATUS_LABEL: Record<ProviderStatus, string> = {
  draft: 'Incomplete',
  pending_review: 'Under review',
  changes_requested: 'Changes requested',
  approved: 'Verified',
  rejected: 'Rejected',
  suspended: 'Suspended',
};

/** Statuses in which a provider may still edit their profile and documents. */
export const EDITABLE_PROVIDER_STATUSES: ProviderStatus[] = ['draft', 'changes_requested', 'approved'];

export function requiredDocumentsFor(type: ProviderType): DocumentType[] {
  return PROVIDER_TYPE_CONFIG[type].requiredDocuments;
}
