import type { ProviderStatus } from '@okoa/shared';
import type { Tone } from '@okoa/mobile';

/** Partner support line, set per environment. Rows that need it are hidden when it is missing. */
export const SUPPORT_PHONE = process.env.EXPO_PUBLIC_SUPPORT_PHONE || null;

export const PROVIDER_STATUS_TONE: Record<ProviderStatus, Tone> = {
  draft: 'neutral',
  pending_review: 'info',
  changes_requested: 'warning',
  approved: 'success',
  rejected: 'danger',
  suspended: 'danger',
};
