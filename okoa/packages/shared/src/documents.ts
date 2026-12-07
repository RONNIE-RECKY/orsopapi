export const DOCUMENT_TYPES = [
  'national_id',
  'owner_photo',
  'trading_licence',
  'business_registration',
  'tin_certificate',
  'trade_certificate',
  'premises_photo',
  'driving_permit',
  'vehicle_logbook',
  'vehicle_insurance',
  'vehicle_photo',
  'petroleum_licence',
] as const;

export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export const DOCUMENT_STATUSES = ['pending', 'approved', 'rejected', 'superseded'] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

export const ACCEPTED_UPLOAD_MIME_TYPES = ['image/jpeg', 'image/png', 'image/heic', 'application/pdf'] as const;
export type UploadMimeType = (typeof ACCEPTED_UPLOAD_MIME_TYPES)[number];

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export interface DocumentTypeConfig {
  label: string;
  hint: string;
  /** Photo-only documents open the camera by default instead of the file picker. */
  photoOnly?: boolean;
}

export const DOCUMENT_CONFIG: Record<DocumentType, DocumentTypeConfig> = {
  national_id: {
    label: 'National ID',
    hint: 'Front side of the owner’s National ID or passport bio page.',
  },
  owner_photo: {
    label: 'Profile photo',
    hint: 'A clear, recent photo of your face. Customers see this when you are assigned.',
    photoOnly: true,
  },
  trading_licence: {
    label: 'Trading licence',
    hint: 'Current trading licence issued by your local authority.',
  },
  business_registration: {
    label: 'Business registration',
    hint: 'Certificate of registration or incorporation.',
  },
  tin_certificate: {
    label: 'TIN certificate',
    hint: 'Tax identification number certificate.',
  },
  trade_certificate: {
    label: 'Trade certificate',
    hint: 'Vocational or technical certificate, if you have one.',
  },
  premises_photo: {
    label: 'Business premises',
    hint: 'Photo of your workshop, shop or station showing the signpost.',
    photoOnly: true,
  },
  driving_permit: {
    label: 'Driving permit',
    hint: 'Valid driving permit with the right class for your tow truck.',
  },
  vehicle_logbook: {
    label: 'Vehicle logbook',
    hint: 'Logbook for the tow truck you will operate.',
  },
  vehicle_insurance: {
    label: 'Vehicle insurance',
    hint: 'Current insurance sticker or certificate for the tow truck.',
  },
  vehicle_photo: {
    label: 'Tow truck photo',
    hint: 'Photo of the truck with the number plate visible.',
    photoOnly: true,
  },
  petroleum_licence: {
    label: 'Petroleum licence',
    hint: 'Operating licence for petroleum retail.',
  },
};
