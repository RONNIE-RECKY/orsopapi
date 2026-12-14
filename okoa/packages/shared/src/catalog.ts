/** What partners sell through the shop: spare parts and bookable car services. */
export const CATALOG_KINDS = ['part', 'service'] as const;
export type CatalogKind = (typeof CATALOG_KINDS)[number];

export const CATALOG_CATEGORIES = [
  'engine',
  'brakes',
  'suspension',
  'electrical',
  'batteries',
  'tyres',
  'filters_fluids',
  'body_glass',
  'transmission',
  'cooling',
  'accessories',
  'servicing',
  'diagnostics',
  'repairs',
  'tyre_services',
  'auto_electrical',
  'bodywork_paint',
  'car_wash',
  'ac_service',
  'inspection',
] as const;
export type CatalogCategory = (typeof CATALOG_CATEGORIES)[number];

export interface CategoryConfig {
  kind: CatalogKind;
  label: string;
  /** MaterialCommunityIcons glyph. */
  icon: string;
}

export const CATEGORY_CONFIG: Record<CatalogCategory, CategoryConfig> = {
  engine: { kind: 'part', label: 'Engine', icon: 'engine' },
  brakes: { kind: 'part', label: 'Brakes', icon: 'car-brake-abs' },
  suspension: { kind: 'part', label: 'Suspension & steering', icon: 'car-cog' },
  electrical: { kind: 'part', label: 'Electrical & lights', icon: 'car-light-high' },
  batteries: { kind: 'part', label: 'Batteries', icon: 'car-battery' },
  tyres: { kind: 'part', label: 'Tyres & wheels', icon: 'tire' },
  filters_fluids: { kind: 'part', label: 'Filters, oils & fluids', icon: 'oil' },
  body_glass: { kind: 'part', label: 'Body & glass', icon: 'car-door' },
  transmission: { kind: 'part', label: 'Gearbox & clutch', icon: 'car-shift-pattern' },
  cooling: { kind: 'part', label: 'Cooling', icon: 'radiator' },
  accessories: { kind: 'part', label: 'Accessories', icon: 'car-seat' },
  servicing: { kind: 'service', label: 'Servicing', icon: 'wrench-clock' },
  diagnostics: { kind: 'service', label: 'Diagnostics', icon: 'stethoscope' },
  repairs: { kind: 'service', label: 'Mechanical repairs', icon: 'car-wrench' },
  tyre_services: { kind: 'service', label: 'Tyres & alignment', icon: 'tire' },
  auto_electrical: { kind: 'service', label: 'Auto electrical', icon: 'lightning-bolt' },
  bodywork_paint: { kind: 'service', label: 'Bodywork & paint', icon: 'spray' },
  car_wash: { kind: 'service', label: 'Car wash & detailing', icon: 'car-wash' },
  ac_service: { kind: 'service', label: 'Air conditioning', icon: 'air-conditioner' },
  inspection: { kind: 'service', label: 'Inspection', icon: 'clipboard-check-outline' },
};

export const CATALOG_KIND_LABEL: Record<CatalogKind, string> = { part: 'Parts', service: 'Services' };

export function categoriesOf(kind: CatalogKind): CatalogCategory[] {
  return CATALOG_CATEGORIES.filter((c) => CATEGORY_CONFIG[c].kind === kind);
}

export const PART_CONDITIONS = ['new', 'used', 'refurbished'] as const;
export type PartCondition = (typeof PART_CONDITIONS)[number];

export const PART_CONDITION_LABEL: Record<PartCondition, string> = {
  new: 'New',
  used: 'Used',
  refurbished: 'Refurbished',
};

/* ---------- Orders ---------- */

export const FULFILMENTS = ['pickup', 'delivery'] as const;
export type Fulfilment = (typeof FULFILMENTS)[number];

export const ORDER_STATUSES = [
  'awaiting_payment',
  'placed',
  'accepted',
  'ready',
  'out_for_delivery',
  'completed',
  'declined',
  'cancelled',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const OPEN_ORDER_STATUSES: OrderStatus[] = [
  'awaiting_payment',
  'placed',
  'accepted',
  'ready',
  'out_for_delivery',
];

/** A shop only sees an order once it is placed: paid in the app, or to be paid in cash. */
export const SHOP_OPEN_ORDER_STATUSES: OrderStatus[] = ['placed', 'accepted', 'ready', 'out_for_delivery'];

/** Minutes a driver has to approve an in-app payment before the order is dropped. */
export const ORDER_PAYMENT_WINDOW_MINUTES = 30;

export const MAX_ORDER_LINES = 10;
export const MAX_ORDER_QUANTITY = 20;

export function isOpenOrder(status: OrderStatus): boolean {
  return OPEN_ORDER_STATUSES.includes(status);
}

/** Next steps a shop can take on an order. Declining is only possible before it is ready. */
export function providerOrderActions(status: OrderStatus, fulfilment: Fulfilment): OrderStatus[] {
  switch (status) {
    case 'placed':
      return ['accepted', 'declined'];
    case 'accepted':
      return fulfilment === 'delivery' ? ['out_for_delivery', 'declined'] : ['ready', 'completed', 'declined'];
    case 'ready':
    case 'out_for_delivery':
      return ['completed'];
    default:
      return [];
  }
}

export function canProviderMoveOrder(from: OrderStatus, to: OrderStatus, fulfilment: Fulfilment): boolean {
  return providerOrderActions(from, fulfilment).includes(to);
}

export function canCustomerCancelOrder(status: OrderStatus): boolean {
  return status === 'awaiting_payment' || status === 'placed' || status === 'accepted';
}

export function orderStatusLabel(status: OrderStatus, fulfilment: Fulfilment): string {
  switch (status) {
    case 'awaiting_payment':
      return 'Waiting for your payment';
    case 'placed':
      return 'Waiting for the shop to confirm';
    case 'accepted':
      return fulfilment === 'delivery' ? 'Confirmed, preparing for delivery' : 'Confirmed by the shop';
    case 'ready':
      return 'Ready, visit the shop';
    case 'out_for_delivery':
      return 'On the way to you';
    case 'completed':
      return 'Completed';
    case 'declined':
      return 'Declined by the shop';
    case 'cancelled':
      return 'Cancelled';
  }
}

/** How the shop sees an order in its list. */
export function providerOrderStatusLabel(status: OrderStatus, fulfilment: Fulfilment): string {
  switch (status) {
    case 'awaiting_payment':
      return 'Awaiting payment';
    case 'placed':
      return 'New order';
    case 'accepted':
      return fulfilment === 'delivery' ? 'Accepted, to deliver' : 'Accepted';
    case 'ready':
      return 'Ready for collection';
    case 'out_for_delivery':
      return 'Out for delivery';
    case 'completed':
      return 'Completed';
    case 'declined':
      return 'Declined';
    case 'cancelled':
      return 'Cancelled';
  }
}

export function providerOrderActionLabel(to: OrderStatus, fulfilment: Fulfilment): string {
  switch (to) {
    case 'accepted':
      return 'Accept order';
    case 'ready':
      return 'Mark as ready';
    case 'out_for_delivery':
      return 'Out for delivery';
    case 'completed':
      return fulfilment === 'delivery' ? 'Mark as delivered' : 'Mark as collected';
    case 'declined':
      return 'Decline';
    default:
      return to;
  }
}

export function fulfilmentLabel(fulfilment: Fulfilment, kind: CatalogKind): string {
  if (fulfilment === 'pickup') return kind === 'service' ? 'At the shop' : 'Collect from the shop';
  return kind === 'service' ? 'At my location' : 'Deliver to me';
}

/** "45 min", "1.5 h", "2 days": how long a listed service usually takes. */
export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = minutes / 60;
  if (hours < 24) return Number.isInteger(hours) ? `${hours} h` : `${hours.toFixed(1)} h`;
  const days = Math.round(hours / 24);
  return days === 1 ? '1 day' : `${days} days`;
}
