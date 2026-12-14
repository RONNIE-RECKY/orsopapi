/**
 * The partner ledger. Okoa charges partners a monthly subscription and a
 * service fee per job or shop order. Money a driver pays in the app is held for
 * the partner and credited here, so fees are netted off before each payout.
 *
 * A positive balance is owed to Okoa; a negative one is owed to the partner.
 */
export const CHARGE_KINDS = ['subscription', 'service_fee', 'adjustment', 'collection', 'payout'] as const;
export type ChargeKind = (typeof CHARGE_KINDS)[number];

export const PAYMENT_METHODS = ['mobile_money', 'cash', 'bank_transfer'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_STATUSES = ['pending', 'confirmed', 'failed'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/**
 * trial: within the free trial. active: nothing owed or the balance is not due
 * yet. due: something is owed and the grace period is running. overdue: the
 * grace period has passed and the business cannot take work until it pays.
 */
export const BILLING_STANDINGS = ['trial', 'active', 'due', 'overdue'] as const;
export type BillingStanding = (typeof BILLING_STANDINGS)[number];

export const CHARGE_KIND_LABEL: Record<ChargeKind, string> = {
  subscription: 'Monthly subscription',
  service_fee: 'Service fee',
  adjustment: 'Adjustment',
  collection: 'Paid in the app',
  payout: 'Payout',
};

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  mobile_money: 'Mobile money',
  cash: 'Cash',
  bank_transfer: 'Bank transfer',
};

export const BILLING_STANDING_LABEL: Record<BillingStanding, string> = {
  trial: 'Free trial',
  active: 'Up to date',
  due: 'Payment due',
  overdue: 'Overdue',
};

export interface LedgerCharge {
  amount: number;
  createdAt: Date;
}

/**
 * Payments settle the oldest charges first. Returns when the oldest charge that
 * is still unpaid was raised, or null when the account is settled.
 */
export function oldestUnpaidCharge<T extends LedgerCharge>(charges: T[], paid: number): T | null {
  // Credits (negative charges) count as money already received, whenever they were given.
  let covered = paid - charges.filter((c) => c.amount < 0).reduce((sum, c) => sum + c.amount, 0);
  const owed = charges.filter((c) => c.amount > 0).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  for (const charge of owed) {
    if (covered < charge.amount) return charge;
    covered -= charge.amount;
  }
  return null;
}

export function addMonths(date: Date, months: number): Date {
  const d = new Date(date.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d;
}
