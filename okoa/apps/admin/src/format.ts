import {
  DOCUMENT_CONFIG,
  type BillingStanding,
  type DocumentType,
  type MobilePaymentStatus,
  type OrderStatus,
  type PaymentStatus,
  type ProviderStatus,
  type RequestStatus,
} from '@okoa/shared';

export type Tone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'info';

export const PROVIDER_TONE: Record<ProviderStatus, Tone> = {
  draft: 'neutral',
  pending_review: 'info',
  changes_requested: 'warning',
  approved: 'success',
  rejected: 'danger',
  suspended: 'danger',
};

export const REQUEST_TONE: Record<RequestStatus, Tone> = {
  searching: 'warning',
  accepted: 'info',
  en_route: 'info',
  arrived: 'brand',
  in_progress: 'brand',
  completed: 'success',
  cancelled: 'neutral',
  expired: 'danger',
};

export const REQUEST_LABEL: Record<RequestStatus, string> = {
  searching: 'Searching',
  accepted: 'Accepted',
  en_route: 'En route',
  arrived: 'Arrived',
  in_progress: 'In progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
  expired: 'Expired',
};

export const ORDER_TONE: Record<OrderStatus, Tone> = {
  awaiting_payment: 'neutral',
  placed: 'warning',
  accepted: 'info',
  ready: 'brand',
  out_for_delivery: 'brand',
  completed: 'success',
  declined: 'danger',
  cancelled: 'neutral',
};

export const ORDER_LABEL: Record<OrderStatus, string> = {
  awaiting_payment: 'Awaiting payment',
  placed: 'Placed',
  accepted: 'Accepted',
  ready: 'Ready',
  out_for_delivery: 'Out for delivery',
  completed: 'Completed',
  declined: 'Declined',
  cancelled: 'Cancelled',
};

export const STANDING_TONE: Record<BillingStanding, Tone> = {
  trial: 'brand',
  active: 'success',
  due: 'warning',
  overdue: 'danger',
};

export const PAYMENT_TONE: Record<PaymentStatus, Tone> = {
  pending: 'warning',
  confirmed: 'success',
  failed: 'danger',
};

export const MOBILE_PAYMENT_TONE: Record<MobilePaymentStatus, Tone> = {
  pending: 'info',
  successful: 'success',
  failed: 'danger',
  refund_due: 'warning',
  refunded: 'neutral',
};

const dateOnly = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export function formatDate(iso: string | null | undefined) {
  return iso ? dateOnly.format(new Date(iso)) : '—';
}

const dateTime = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

export function formatDateTime(iso: string | null | undefined) {
  return iso ? dateTime.format(new Date(iso)) : '—';
}

export function timeAgo(iso: string | null | undefined, now = Date.now()) {
  if (!iso) return '—';
  const minutes = Math.round((now - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}

const AUDIT_LABEL: Record<string, string> = {
  'provider.submitted': 'Submitted for review',
  'provider.resubmitted': 'Resubmitted',
  'provider.approve': 'Approved',
  'provider.request_changes': 'Changes requested',
  'provider.reject': 'Application rejected',
  'provider.suspend': 'Suspended',
  'provider.reinstate': 'Reinstated',
  'billing.payment_recorded': 'Payment recorded',
  'billing.payment_confirmed': 'Payment confirmed',
  'billing.payment_failed': 'Payment not matched',
  'billing.adjusted': 'Balance adjusted',
};

export function auditLabel(action: string, documentType: DocumentType | null) {
  if (documentType) {
    const verb = action === 'document.approved' ? 'approved' : 'sent back';
    return `${DOCUMENT_CONFIG[documentType].label} ${verb}`;
  }
  return AUDIT_LABEL[action] ?? action.split('.').pop()!.replace(/_/g, ' ');
}
