import { describe, expect, it } from 'vitest';
import { distanceMeters, formatDistance, formatEta } from '../src/geo';
import {
  chargedAtPairing,
  feeableAmount,
  formatMoney,
  formatPriceRange,
  isJobAllowed,
  jobOptionsFor,
  jobsPricedBy,
  priceGuide,
  quoteJob,
  sellsFuel,
  serviceFee,
  TYPICAL_RATES,
  type RateCard,
} from '../src/pricing';
import { createOrderSchema, providerUpdateSchema } from '../src/schemas';

const towRates: RateCard = { towBase: 120_000, towPerKm: 4_000 };

describe('quoteJob', () => {
  it('returns nothing for a job the provider has not priced', () => {
    expect(quoteJob('jump_start', { diagnosis: 30_000 }, null)).toBeNull();
    expect(quoteJob('tow', { towBase: 120_000 }, null)).toBeNull();
  });

  it('quotes a fixed job at the provider’s own price', () => {
    const q = quoteJob('jump_start', { jumpStart: 20_000 }, null)!;
    expect(q.mode).toBe('fixed');
    expect(q.amount).toBe(20_000);
  });

  it('treats a breakdown repair as an estimate starting at the garage’s diagnosis fee', () => {
    const q = quoteJob('repair', { diagnosis: 35_000 }, null)!;
    expect(q.mode).toBe('estimate');
    expect(q.amount).toBe(35_000);
    expect(q.lines).toEqual([{ label: 'Diagnosis', amount: 35_000 }]);
  });

  it('prices tows by hook-up plus distance', () => {
    const q = quoteJob('tow', towRates, null, { tripMeters: 12_300 })!;
    expect(q.lines).toHaveLength(2);
    expect(q.amount).toBe(120_000 + 49_500);
  });

  it('prices fuel at the station’s pump price plus its delivery fee', () => {
    const q = quoteJob(
      'fuel_delivery',
      { fuelDelivery: 10_000 },
      { diesel: 4_950 },
      {
        fuel: { fuelType: 'diesel', litres: 10 },
      },
    )!;
    expect(q.amount).toBe(49_500 + 10_000);
    expect(q.lines[0]!.goods).toBe(true);
    expect(
      quoteJob(
        'fuel_delivery',
        { fuelDelivery: 10_000 },
        { petrol: 5_000 },
        {
          fuel: { fuelType: 'diesel', litres: 10 },
        },
      ),
    ).toBeNull();
  });

  it('adds a distance charge to fuel delivery when the station sets one', () => {
    const q = quoteJob(
      'fuel_delivery',
      { fuelDelivery: 5_000, fuelDeliveryPerKm: 1_000 },
      { petrol: 5_000 },
      { fuel: { fuelType: 'petrol', litres: 10 }, deliveryMeters: 3_200 },
    )!;
    // 3.2 km at 1,000 a km is 3,200, rounded up to the next 500.
    expect(q.lines[1]).toEqual({ label: 'Delivery, 3.2 km', amount: 5_000 + 3_500 });
    expect(q.amount).toBe(50_000 + 8_500);
  });

  it('sells a fuel only when it is priced and in stock', () => {
    expect(sellsFuel({ petrol: 5_000 }, [], 'petrol')).toBe(true);
    expect(sellsFuel({ petrol: 5_000 }, ['petrol'], 'petrol')).toBe(false);
    expect(sellsFuel({ petrol: 5_000 }, null, 'diesel')).toBe(false);
  });

  it('charges pairing fees only for jobs priced on site', () => {
    expect(chargedAtPairing('repair')).toBe(true);
    expect(chargedAtPairing('jump_start')).toBe(false);
    expect(chargedAtPairing('fuel_delivery')).toBe(false);
  });
});

describe('job choices', () => {
  it('offers fixed jobs for battery and tyre trouble, always with a repair fallback', () => {
    expect(jobOptionsFor('mechanic', 'flat_battery')).toEqual(['jump_start', 'battery_replacement', 'repair']);
    expect(jobOptionsFor('mechanic', 'overheating')).toEqual(['repair']);
    expect(jobOptionsFor('tow')).toEqual(['tow']);
    expect(isJobAllowed('mechanic', 'overheating', 'jump_start')).toBe(false);
  });

  it('lists the jobs a business will be offered with its current prices', () => {
    expect(jobsPricedBy('auto_electrician', { diagnosis: 30_000, jumpStart: 20_000 }, null)).toEqual([
      'repair',
      'jump_start',
    ]);
    expect(jobsPricedBy('tow_operator', towRates, null)).toEqual(['tow']);
    expect(jobsPricedBy('fuel_station', { fuelDelivery: 10_000 }, null)).toEqual([]);
    expect(jobsPricedBy('fuel_station', { fuelDelivery: 10_000 }, { petrol: 5_000 })).toEqual(['fuel_delivery']);
    expect(jobsPricedBy('spare_parts', { orderDelivery: 5_000 }, null)).toEqual([]);
  });
});

describe('price guide', () => {
  it('spans the nearby quotes', () => {
    const quotes = [20_000, 30_000, 25_000].map((p) => quoteJob('jump_start', { jumpStart: p }, null)!);
    const guide = priceGuide('jump_start', quotes);
    expect(guide).toMatchObject({ low: 20_000, high: 30_000, sampleSize: 3, mode: 'fixed' });
    expect(formatPriceRange(guide)).toBe('UGX 20,000 – 30,000');
  });

  it('falls back to typical prices when nobody nearby has priced the job', () => {
    const guide = priceGuide('repair', []);
    expect(guide).toMatchObject({ low: TYPICAL_RATES.diagnosis, high: TYPICAL_RATES.diagnosis, sampleSize: 0 });
    expect(formatPriceRange(guide)).toBe('UGX 30,000');
  });
});

describe('service fee', () => {
  it('excludes goods sold at cost', () => {
    const q = quoteJob(
      'fuel_delivery',
      { fuelDelivery: 10_000 },
      { petrol: 5_000 },
      {
        fuel: { fuelType: 'petrol', litres: 20 },
      },
    )!;
    expect(feeableAmount(q.amount, q)).toBe(10_000);
    expect(feeableAmount(85_000, null)).toBe(85_000);
  });

  it('rounds to the nearest hundred', () => {
    expect(serviceFee(45_000, 10)).toBe(4_500);
    expect(serviceFee(33_333, 10)).toBe(3_300);
    expect(serviceFee(0, 10)).toBe(0);
  });
});

describe('schemas', () => {
  it('accepts a rate card and rejects unknown rates', () => {
    expect(providerUpdateSchema.safeParse({ rates: { jumpStart: 20_000, diagnosis: null } }).success).toBe(true);
    expect(providerUpdateSchema.safeParse({ rates: { towing: 5 } }).success).toBe(false);
    expect(providerUpdateSchema.safeParse({ rates: { jumpStart: -1 } }).success).toBe(false);
  });

  it('needs a delivery address for delivered orders', () => {
    const line = { itemId: '7d4f5d4e-8a43-4b0e-9a3a-0c8d0a8f2f11', quantity: 2 };
    expect(createOrderSchema.safeParse({ lines: [line], fulfilment: 'pickup' }).success).toBe(true);
    expect(createOrderSchema.safeParse({ lines: [line], fulfilment: 'delivery' }).success).toBe(false);
  });
});

describe('geo helpers', () => {
  it('measures Kampala to Entebbe at roughly 34 km', () => {
    const d = distanceMeters({ lat: 0.3136, lng: 32.5811 }, { lat: 0.0512, lng: 32.4637 });
    expect(d / 1000).toBeGreaterThan(30);
    expect(d / 1000).toBeLessThan(35);
  });

  it('formats distances and ETAs', () => {
    expect(formatDistance(430)).toBe('430 m');
    expect(formatDistance(4321)).toBe('4.3 km');
    expect(formatEta(11_000)).toBe('30 min');
    expect(formatMoney(45000)).toBe('UGX 45,000');
  });
});
