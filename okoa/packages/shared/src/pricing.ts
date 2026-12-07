import type { FuelType, ServiceKind } from './requests';

export const DEFAULT_CURRENCY = 'UGX';

export interface PricingTable {
  currency: string;
  mechanicCallout: number;
  mechanicPerKm: number;
  mechanicFreeKm: number;
  towBase: number;
  towPerKm: number;
  fuelDeliveryFee: number;
  fuelPricePerLitre: Record<FuelType, number>;
}

/** Launch defaults for Kampala. The API reads overrides from configuration. */
export const DEFAULT_PRICING: PricingTable = {
  currency: DEFAULT_CURRENCY,
  mechanicCallout: 30_000,
  mechanicPerKm: 2_000,
  mechanicFreeKm: 3,
  towBase: 150_000,
  towPerKm: 5_000,
  fuelDeliveryFee: 15_000,
  fuelPricePerLitre: { petrol: 5_100, diesel: 4_900 },
};

export interface EstimateInput {
  service: ServiceKind;
  /** Distance from the nearest provider to the pickup, when known. */
  approachMeters?: number;
  /** Pickup to drop-off distance for tows. */
  tripMeters?: number;
  fuelType?: FuelType;
  litres?: number;
}

export interface Estimate {
  currency: string;
  amount: number;
  breakdown: { label: string; amount: number }[];
}

const roundTo = (value: number, step: number) => Math.ceil(value / step) * step;

export function estimatePrice(input: EstimateInput, table: PricingTable = DEFAULT_PRICING): Estimate {
  const lines: { label: string; amount: number }[] = [];

  if (input.service === 'mechanic') {
    lines.push({ label: 'Call-out fee', amount: table.mechanicCallout });
    const km = Math.max(0, (input.approachMeters ?? 0) / 1000 - table.mechanicFreeKm);
    if (km > 0) lines.push({ label: 'Distance', amount: roundTo(km * table.mechanicPerKm, 500) });
  }

  if (input.service === 'tow') {
    lines.push({ label: 'Hook-up', amount: table.towBase });
    const km = (input.tripMeters ?? 0) / 1000;
    if (km > 0) lines.push({ label: `Towing ${km.toFixed(1)} km`, amount: roundTo(km * table.towPerKm, 1000) });
  }

  if (input.service === 'fuel') {
    const litres = input.litres ?? 0;
    const fuelType = input.fuelType ?? 'petrol';
    lines.push({
      label: `${litres} L ${fuelType}`,
      amount: roundTo(litres * table.fuelPricePerLitre[fuelType], 100),
    });
    lines.push({ label: 'Delivery', amount: table.fuelDeliveryFee });
  }

  return {
    currency: table.currency,
    amount: lines.reduce((sum, l) => sum + l.amount, 0),
    breakdown: lines,
  };
}

export function formatMoney(amount: number, currency = DEFAULT_CURRENCY): string {
  return `${currency} ${Math.round(amount).toLocaleString('en-US')}`;
}
