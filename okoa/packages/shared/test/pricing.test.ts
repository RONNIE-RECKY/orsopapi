import { describe, expect, it } from 'vitest';
import { distanceMeters, formatDistance, formatEta } from '../src/geo';
import { DEFAULT_PRICING, estimatePrice, formatMoney } from '../src/pricing';

describe('estimatePrice', () => {
  it('charges only the call-out within the free radius', () => {
    const e = estimatePrice({ service: 'mechanic', approachMeters: 2500 });
    expect(e.amount).toBe(DEFAULT_PRICING.mechanicCallout);
  });

  it('adds distance for far-away mechanics', () => {
    const e = estimatePrice({ service: 'mechanic', approachMeters: 8000 });
    expect(e.amount).toBe(DEFAULT_PRICING.mechanicCallout + 10_000);
  });

  it('prices tows by trip length', () => {
    const e = estimatePrice({ service: 'tow', tripMeters: 12_300 });
    expect(e.breakdown).toHaveLength(2);
    expect(e.amount).toBe(150_000 + 62_000);
  });

  it('prices fuel by litre plus delivery', () => {
    const e = estimatePrice({ service: 'fuel', fuelType: 'diesel', litres: 10 });
    expect(e.amount).toBe(49_000 + 15_000);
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
