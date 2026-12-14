/**
 * Money drivers (and partners paying their bill) send through the app. Every
 * payment is a mobile money request: the payer approves it on their phone and
 * the gateway tells us whether it went through.
 */
export const MOBILE_PAYMENT_PURPOSES = ['service_fee', 'job', 'order', 'partner_billing'] as const;
export type MobilePaymentPurpose = (typeof MOBILE_PAYMENT_PURPOSES)[number];

/**
 * pending: waiting for the payer to approve. refund_due: the money has to go
 * back and finance has not sent it yet.
 */
export const MOBILE_PAYMENT_STATUSES = ['pending', 'successful', 'failed', 'refund_due', 'refunded'] as const;
export type MobilePaymentStatus = (typeof MOBILE_PAYMENT_STATUSES)[number];

/** How a driver settles a job or a shop order. */
export const SETTLEMENT_METHODS = ['mobile_money', 'cash'] as const;
export type SettlementMethod = (typeof SETTLEMENT_METHODS)[number];

export const MOBILE_PAYMENT_PURPOSE_LABEL: Record<MobilePaymentPurpose, string> = {
  service_fee: 'Service fee',
  job: 'Job payment',
  order: 'Shop order',
  partner_billing: 'Partner bill',
};

export const MOBILE_PAYMENT_STATUS_LABEL: Record<MobilePaymentStatus, string> = {
  pending: 'Waiting for approval',
  successful: 'Paid',
  failed: 'Failed',
  refund_due: 'Refund due',
  refunded: 'Refunded',
};

export const SETTLEMENT_METHOD_LABEL: Record<SettlementMethod, string> = {
  mobile_money: 'Mobile money',
  cash: 'Cash',
};

/** Money that has left the payer and not been sent back. */
export function isMoneyHeld(status: MobilePaymentStatus): boolean {
  return status === 'successful' || status === 'refund_due';
}
