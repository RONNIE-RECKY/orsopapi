import type { FuelOrder } from './dto';
import { formatDistance } from './geo';
import type { ProviderType } from './providers';
import { ISSUE_LABEL, providerTypesForRequest, type FuelType, type IssueType, type ServiceKind } from './requests';

export const DEFAULT_CURRENCY = 'UGX';

/**
 * What the customer is actually buying. Jobs a provider can price before seeing
 * the car are sold at the provider's fixed price; a breakdown nobody has
 * diagnosed yet is an estimate: each garage's diagnosis fee is known, the
 * repair is agreed on site.
 */
export const JOB_TYPES = [
  'repair',
  'jump_start',
  'battery_replacement',
  'puncture_repair',
  'wheel_change',
  'tow',
  'fuel_delivery',
] as const;
export type JobType = (typeof JOB_TYPES)[number];

export const PRICING_MODES = ['fixed', 'estimate'] as const;
export type PricingMode = (typeof PRICING_MODES)[number];

/** Prices a provider sets for themselves. All amounts are whole shillings. */
export const RATE_KEYS = [
  'diagnosis',
  'jumpStart',
  'batteryReplacement',
  'punctureRepair',
  'wheelChange',
  'towBase',
  'towPerKm',
  'fuelDelivery',
  'fuelDeliveryPerKm',
  'orderDelivery',
] as const;
export type RateKey = (typeof RATE_KEYS)[number];
export type RateCard = Partial<Record<RateKey, number>>;
export type FuelPrices = Partial<Record<FuelType, number>>;

export interface JobTypeConfig {
  label: string;
  description: string;
  service: ServiceKind;
  pricing: PricingMode;
  /** Rates a provider must have set before they are offered this job. */
  requires: RateKey[];
  /** MaterialCommunityIcons glyph. */
  icon: string;
}

export const JOB_TYPE_CONFIG: Record<JobType, JobTypeConfig> = {
  repair: {
    label: 'Breakdown repair',
    description: 'A mechanic finds the fault on site. You agree the repair price after diagnosis.',
    service: 'mechanic',
    pricing: 'estimate',
    requires: ['diagnosis'],
    icon: 'car-wrench',
  },
  jump_start: {
    label: 'Jump start',
    description: 'Get a flat battery going again.',
    service: 'mechanic',
    pricing: 'fixed',
    requires: ['jumpStart'],
    icon: 'flash',
  },
  battery_replacement: {
    label: 'New battery fitted',
    description: 'A standard battery brought to you and fitted.',
    service: 'mechanic',
    pricing: 'fixed',
    requires: ['batteryReplacement'],
    icon: 'car-battery',
  },
  puncture_repair: {
    label: 'Puncture repair',
    description: 'The puncture fixed where you are.',
    service: 'mechanic',
    pricing: 'fixed',
    requires: ['punctureRepair'],
    icon: 'tire',
  },
  wheel_change: {
    label: 'Fit my spare wheel',
    description: 'The flat swapped for your spare.',
    service: 'mechanic',
    pricing: 'fixed',
    requires: ['wheelChange'],
    icon: 'car-tire-alert',
  },
  tow: {
    label: 'Tow',
    description: 'Hook-up plus a rate per km to your drop-off.',
    service: 'tow',
    pricing: 'fixed',
    requires: ['towBase', 'towPerKm'],
    icon: 'tow-truck',
  },
  fuel_delivery: {
    label: 'Fuel delivery',
    description: 'Fuel at the station’s pump price, plus delivery by distance.',
    service: 'fuel',
    pricing: 'fixed',
    requires: ['fuelDelivery'],
    icon: 'gas-station',
  },
};

/**
 * Jobs nobody can price before seeing the car. A flat service fee is charged to
 * both sides the moment a provider is paired with the driver, because the final
 * price is only agreed on site.
 */
export function chargedAtPairing(job: JobType): boolean {
  return JOB_TYPE_CONFIG[job].pricing === 'estimate';
}

/** How a job is named in lists and headings, e.g. "Breakdown · Overheating" or "Jump start". */
export function jobTitle(job: JobType, issue?: IssueType | null): string {
  if (job === 'repair') return issue ? `Breakdown · ${ISSUE_LABEL[issue]}` : 'Breakdown repair';
  if (job === 'tow' && issue) return `Tow · ${ISSUE_LABEL[issue]}`;
  return JOB_TYPE_CONFIG[job].label;
}

export interface RateFieldConfig {
  label: string;
  hint: string;
  /** Shown after the amount, e.g. "per km". */
  unit?: string;
}

export const RATE_FIELD_CONFIG: Record<RateKey, RateFieldConfig> = {
  diagnosis: {
    label: 'Diagnosis fee',
    hint: 'What you charge to come to the car and find the fault. Drivers see it before asking; the repair is agreed after.',
  },
  jumpStart: { label: 'Jump start', hint: 'Your fixed price, including travel.' },
  batteryReplacement: {
    label: 'New battery fitted',
    hint: 'A standard car battery supplied and fitted. Larger batteries are agreed on site.',
  },
  punctureRepair: { label: 'Puncture repair', hint: 'Your fixed price, including travel.' },
  wheelChange: { label: 'Fit spare wheel', hint: 'Swapping a flat for the customer’s spare.' },
  towBase: { label: 'Tow hook-up', hint: 'Charged on every tow.' },
  towPerKm: { label: 'Towing rate', hint: 'Multiplied by the road distance to the drop-off.', unit: 'per km' },
  fuelDelivery: {
    label: 'Delivery base fee',
    hint: 'Charged on every fuel delivery, on top of the pump price for the litres ordered.',
  },
  fuelDeliveryPerKm: {
    label: 'Delivery distance rate',
    hint: 'Multiplied by the road distance from your station to the driver. Leave empty for a flat fee.',
    unit: 'per km',
  },
  orderDelivery: {
    label: 'Shop orders to the customer',
    hint: 'Charged when a part is delivered or a service is done at the customer’s location. Leave empty if customers come to you.',
  },
};

/** Which prices each kind of business sets, in the order the partner app asks for them. */
export const PROVIDER_RATE_KEYS: Record<ProviderType, RateKey[]> = {
  mechanic: ['diagnosis', 'jumpStart', 'batteryReplacement', 'punctureRepair', 'wheelChange', 'orderDelivery'],
  auto_electrician: ['diagnosis', 'jumpStart', 'batteryReplacement', 'orderDelivery'],
  tyre_service: ['diagnosis', 'punctureRepair', 'wheelChange', 'orderDelivery'],
  tow_operator: ['towBase', 'towPerKm'],
  fuel_station: ['fuelDelivery', 'fuelDeliveryPerKm', 'orderDelivery'],
  spare_parts: ['orderDelivery'],
  car_wash: ['orderDelivery'],
};

/** Market prices in Kampala, shown before any nearby provider has priced a job. */
export const TYPICAL_RATES: Required<RateCard> = {
  diagnosis: 30_000,
  jumpStart: 25_000,
  batteryReplacement: 350_000,
  punctureRepair: 15_000,
  wheelChange: 20_000,
  towBase: 150_000,
  towPerKm: 5_000,
  fuelDelivery: 8_000,
  fuelDeliveryPerKm: 1_500,
  orderDelivery: 10_000,
};

export const TYPICAL_FUEL_PRICES: Record<FuelType, number> = { petrol: 5_100, diesel: 4_900 };

/** A station sells a fuel when it has a pump price for it and has not marked it out of stock. */
export function sellsFuel(
  prices: FuelPrices | null | undefined,
  outOfStock: readonly FuelType[] | null | undefined,
  fuelType: FuelType,
): boolean {
  const price = prices?.[fuelType];
  return typeof price === 'number' && price > 0 && !(outOfStock ?? []).includes(fuelType);
}

/** Fixed jobs a driver can pick for an issue. "Not sure" is always a breakdown repair. */
const ISSUE_JOBS: Partial<Record<IssueType, JobType[]>> = {
  flat_battery: ['jump_start', 'battery_replacement'],
  flat_tyre: ['puncture_repair', 'wheel_change'],
};

export function jobOptionsFor(service: ServiceKind, issue?: IssueType | null): JobType[] {
  if (service === 'tow') return ['tow'];
  if (service === 'fuel') return ['fuel_delivery'];
  return [...(issue ? (ISSUE_JOBS[issue] ?? []) : []), 'repair'];
}

export function defaultJobFor(service: ServiceKind): JobType {
  return service === 'tow' ? 'tow' : service === 'fuel' ? 'fuel_delivery' : 'repair';
}

export function isJobAllowed(service: ServiceKind, issue: IssueType | null | undefined, job: JobType): boolean {
  return jobOptionsFor(service, issue).includes(job);
}

export function providerTypesForJob(job: JobType, issue?: IssueType | null): ProviderType[] {
  switch (job) {
    case 'repair':
      return providerTypesForRequest('mechanic', issue);
    case 'jump_start':
    case 'battery_replacement':
      return ['auto_electrician', 'mechanic'];
    case 'puncture_repair':
    case 'wheel_change':
      return ['tyre_service', 'mechanic'];
    case 'tow':
      return ['tow_operator'];
    case 'fuel_delivery':
      return ['fuel_station'];
  }
}

/** Every kind of business that can be sent a breakdown, whatever the issue. */
const REPAIR_PROVIDER_TYPES: ProviderType[] = ['mechanic', 'auto_electrician', 'tyre_service'];

export function hasRate(rates: RateCard | null | undefined, key: RateKey): boolean {
  const value = rates?.[key];
  return typeof value === 'number' && value > 0;
}

/** Jobs a business will be offered with its current prices. */
export function jobsPricedBy(type: ProviderType, rates: RateCard | null, fuelPrices: FuelPrices | null): JobType[] {
  return JOB_TYPES.filter((job) => {
    const config = JOB_TYPE_CONFIG[job];
    const eligible = job === 'repair' ? REPAIR_PROVIDER_TYPES : providerTypesForJob(job);
    if (!eligible.includes(type)) return false;
    if (!config.requires.every((k) => hasRate(rates, k))) return false;
    if (job === 'fuel_delivery') return Object.values(fuelPrices ?? {}).some((p) => typeof p === 'number' && p > 0);
    return true;
  });
}

/* ---------- Quotes ---------- */

export interface QuoteLine {
  label: string;
  amount: number;
  /** Goods passed on at cost, such as fuel. Not counted towards the service fee. */
  goods?: boolean;
}

export interface Quote {
  job: JobType;
  mode: PricingMode;
  currency: string;
  /** For fixed jobs, the price. For estimates, the known part (the diagnosis fee). */
  amount: number;
  lines: QuoteLine[];
}

export interface QuoteContext {
  /** Road distance from pickup to drop-off, for tows. */
  tripMeters?: number;
  /** Road distance from the station to the driver, for fuel deliveries. */
  deliveryMeters?: number;
  fuel?: FuelOrder | null;
}

export const DIAGNOSIS_LINE = 'Diagnosis';
export const REPAIR_LINE = 'Repair agreed on site';

/**
 * The lines of a provider's bill: the locked quote for a fixed job, or the
 * diagnosis fee plus the repair price agreed with the driver.
 */
export function billLines(quote: Quote | null, amount: number): QuoteLine[] {
  if (!quote) return [{ label: 'Total', amount }];
  if (quote.mode === 'fixed') return quote.lines;
  const repair = amount - quote.amount;
  return [
    { label: DIAGNOSIS_LINE, amount: quote.amount },
    ...(repair > 0 ? [{ label: REPAIR_LINE, amount: repair }] : []),
  ];
}

const roundTo = (value: number, step: number) => Math.ceil(value / step) * step;

/** One provider's price for a job, or null if they have not priced it. */
export function quoteJob(
  job: JobType,
  rates: RateCard | null,
  fuelPrices: FuelPrices | null,
  context: QuoteContext = {},
  currency = DEFAULT_CURRENCY,
): Quote | null {
  const config = JOB_TYPE_CONFIG[job];
  if (!config.requires.every((k) => hasRate(rates, k))) return null;
  const r = rates as Required<RateCard>;
  const lines: QuoteLine[] = [];

  switch (job) {
    case 'repair':
      lines.push({ label: DIAGNOSIS_LINE, amount: r.diagnosis });
      break;
    case 'jump_start':
      lines.push({ label: 'Jump start', amount: r.jumpStart });
      break;
    case 'battery_replacement':
      lines.push({ label: 'Battery supplied and fitted', amount: r.batteryReplacement });
      break;
    case 'puncture_repair':
      lines.push({ label: 'Puncture repair', amount: r.punctureRepair });
      break;
    case 'wheel_change':
      lines.push({ label: 'Fit spare wheel', amount: r.wheelChange });
      break;
    case 'tow': {
      lines.push({ label: 'Hook-up', amount: r.towBase });
      const km = (context.tripMeters ?? 0) / 1000;
      if (km > 0) lines.push({ label: `Towing ${km.toFixed(1)} km`, amount: roundTo(km * r.towPerKm, 500) });
      break;
    }
    case 'fuel_delivery': {
      const fuel = context.fuel;
      const perLitre = fuel ? fuelPrices?.[fuel.fuelType] : undefined;
      if (!fuel || !perLitre) return null;
      lines.push({
        label: `${fuel.litres} L ${fuel.fuelType} at ${formatMoney(perLitre, currency)}`,
        amount: roundTo(fuel.litres * perLitre, 100),
        goods: true,
      });
      const meters = context.deliveryMeters ?? 0;
      const perKm = rates?.fuelDeliveryPerKm ?? 0;
      const distance = perKm > 0 && meters > 0 ? roundTo((meters / 1000) * perKm, 500) : 0;
      lines.push({
        label: distance > 0 ? `Delivery, ${formatDistance(meters)}` : 'Delivery',
        amount: r.fuelDelivery + distance,
      });
      break;
    }
  }

  return {
    job,
    mode: config.pricing,
    currency,
    amount: lines.reduce((sum, l) => sum + l.amount, 0),
    lines,
  };
}

export function typicalQuote(job: JobType, context: QuoteContext = {}): Quote {
  return quoteJob(job, TYPICAL_RATES, TYPICAL_FUEL_PRICES, context)!;
}

/**
 * The price range a driver sees before anyone accepts: the spread of quotes from
 * providers who could take the job, or typical market prices when none have
 * priced it yet.
 */
export interface PriceGuide {
  job: JobType;
  mode: PricingMode;
  currency: string;
  low: number;
  high: number;
  /** How many nearby providers the range is drawn from. 0 means typical prices. */
  sampleSize: number;
  /** Breakdown of the lowest quote. */
  lines: QuoteLine[];
}

export function priceGuide(job: JobType, quotes: Quote[], context: QuoteContext = {}): PriceGuide {
  const pool = quotes.length > 0 ? quotes : [typicalQuote(job, context)];
  const sorted = [...pool].sort((a, b) => a.amount - b.amount);
  const lowest = sorted[0]!;
  return {
    job,
    mode: JOB_TYPE_CONFIG[job].pricing,
    currency: lowest.currency,
    low: lowest.amount,
    high: sorted[sorted.length - 1]!.amount,
    sampleSize: quotes.length,
    lines: lowest.lines,
  };
}

/** The part of an amount that earns the platform a service fee: everything but goods sold at cost. */
export function feeableAmount(total: number, quote: Pick<Quote, 'lines'> | null): number {
  const goods = (quote?.lines ?? []).filter((l) => l.goods).reduce((sum, l) => sum + l.amount, 0);
  return Math.max(0, total - goods);
}

export function serviceFee(base: number, percent: number): number {
  if (base <= 0 || percent <= 0) return 0;
  return Math.round((base * percent) / 100 / 100) * 100;
}

export function formatMoney(amount: number, currency = DEFAULT_CURRENCY): string {
  return `${currency} ${Math.round(amount).toLocaleString('en-US')}`;
}

export function formatPriceRange(guide: Pick<PriceGuide, 'low' | 'high' | 'currency'>): string {
  if (guide.low === guide.high) return formatMoney(guide.low, guide.currency);
  return `${formatMoney(guide.low, guide.currency)} – ${Math.round(guide.high).toLocaleString('en-US')}`;
}
