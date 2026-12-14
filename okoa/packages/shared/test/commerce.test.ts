import { describe, expect, it } from 'vitest';
import { addMonths, oldestUnpaidCharge } from '../src/billing';
import {
  formatDuration,
  canCustomerCancelOrder,
  canProviderMoveOrder,
  categoriesOf,
  CATEGORY_CONFIG,
  providerOrderActions,
} from '../src/catalog';
import { catalogItemSchema } from '../src/schemas';

const day = (n: number) => new Date(Date.UTC(2026, 0, n));

describe('billing ledger', () => {
  const charges = [
    { amount: 50_000, createdAt: day(1) },
    { amount: 4_000, createdAt: day(5) },
    { amount: 6_000, createdAt: day(9) },
  ];

  it('settles the oldest charges first', () => {
    expect(oldestUnpaidCharge(charges, 0)?.createdAt).toEqual(day(1));
    expect(oldestUnpaidCharge(charges, 50_000)?.createdAt).toEqual(day(5));
    expect(oldestUnpaidCharge(charges, 52_000)?.createdAt).toEqual(day(5));
    expect(oldestUnpaidCharge(charges, 60_000)).toBeNull();
  });

  it('counts credits as payments', () => {
    expect(oldestUnpaidCharge([...charges, { amount: -10_000, createdAt: day(10) }], 50_000)).toBeNull();
  });

  it('adds calendar months without spilling into the next month', () => {
    expect(addMonths(new Date('2026-01-31T10:00:00Z'), 1).toISOString()).toBe('2026-02-28T10:00:00.000Z');
    expect(addMonths(new Date('2026-03-15T00:00:00Z'), 1).toISOString()).toBe('2026-04-15T00:00:00.000Z');
  });
});

describe('orders', () => {
  it('lets the shop decline until the order is ready', () => {
    expect(providerOrderActions('placed', 'pickup')).toEqual(['accepted', 'declined']);
    expect(canProviderMoveOrder('accepted', 'out_for_delivery', 'delivery')).toBe(true);
    expect(canProviderMoveOrder('accepted', 'out_for_delivery', 'pickup')).toBe(false);
    expect(canProviderMoveOrder('ready', 'declined', 'pickup')).toBe(false);
    expect(canProviderMoveOrder('completed', 'accepted', 'pickup')).toBe(false);
  });

  it('keeps unpaid orders away from the shop', () => {
    expect(providerOrderActions('awaiting_payment', 'pickup')).toEqual([]);
    expect(canCustomerCancelOrder('awaiting_payment')).toBe(true);
  });

  it('lets the customer cancel until the order is ready', () => {
    expect(canCustomerCancelOrder('accepted')).toBe(true);
    expect(canCustomerCancelOrder('out_for_delivery')).toBe(false);
  });
});

describe('catalog', () => {
  it('splits categories into parts and services', () => {
    expect(categoriesOf('part')).toContain('brakes');
    expect(categoriesOf('service')).toContain('car_wash');
    expect(categoriesOf('part').every((c) => CATEGORY_CONFIG[c].kind === 'part')).toBe(true);
  });

  it('rejects a category that does not match the kind', () => {
    const item = { kind: 'part', category: 'car_wash', name: 'Brake pads', price: 85_000 };
    expect(catalogItemSchema.safeParse(item).success).toBe(false);
    expect(catalogItemSchema.safeParse({ ...item, category: 'brakes' }).success).toBe(true);
  });

  it('describes service durations', () => {
    expect(formatDuration(45)).toBe('45 min');
    expect(formatDuration(90)).toBe('1.5 h');
    expect(formatDuration(120)).toBe('2 h');
    expect(formatDuration(24 * 60)).toBe('1 day');
    expect(formatDuration(3 * 24 * 60)).toBe('3 days');
  });
});
