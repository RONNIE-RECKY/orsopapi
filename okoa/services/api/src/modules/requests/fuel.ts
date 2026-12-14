import {
  ASSIGNED_REQUEST_STATUSES,
  hasRate,
  quoteJob,
  sellsFuel,
  type FuelStationOptionDTO,
  type FuelStationsQuery,
} from '@okoa/shared';
import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { AppContext } from '../../context';
import { pointSql } from '../../db/geography';
import { providers, serviceRequests } from '../../db/schema';
import { photoUrl, ratesOf, toProviderSummary } from '../providers/mappers';
import { quoteContext } from './pricing';

/** How far a driver can look for a station to deliver to them. */
const SEARCH_RADIUS_KM = 25;

const FUEL_NAME = { petrol: 'Petrol', diesel: 'Diesel' } as const;

/**
 * Fuel stations near a driver with what the order would cost from each. A
 * station can only be chosen while it is online, delivers, sells that fuel
 * and has it in stock, and the driver is inside its delivery area.
 */
export async function fuelStationOptions(
  ctx: AppContext,
  query: FuelStationsQuery,
  onlyProviderId?: string,
): Promise<FuelStationOptionDTO[]> {
  const { db, config, storage } = ctx;
  const origin = { lat: query.lat, lng: query.lng };
  const point = pointSql(origin);
  const staleAfter = new Date(Date.now() - config.dispatch.providerStaleSeconds * 1000);
  const assigned = sql.raw(ASSIGNED_REQUEST_STATUSES.map((s) => `'${s}'`).join(', '));
  const fuel = { fuelType: query.fuelType, litres: query.litres };

  const rows = await db
    .select({
      provider: providers,
      distanceM: sql<number>`round(ST_Distance(${providers.location}, ${point}))::int`,
      busy: sql<boolean>`exists (select 1 from ${serviceRequests} r where r.provider_id = ${providers.id} and r.status in (${assigned}))`,
    })
    .from(providers)
    .where(
      and(
        eq(providers.status, 'approved'),
        eq(providers.type, 'fuel_station'),
        isNull(providers.billingOverdueSince),
        isNotNull(providers.location),
        onlyProviderId
          ? eq(providers.id, onlyProviderId)
          : sql`ST_DWithin(${providers.location}, ${point}, ${SEARCH_RADIUS_KM * 1000})`,
      ),
    )
    .orderBy(sql`${providers.location} <-> ${point}`)
    .limit(20);

  const options = await Promise.all(
    rows.map(async ({ provider: p, distanceM, busy }): Promise<FuelStationOptionDTO> => {
      const rates = ratesOf(p);
      const pricePerLitre = p.fuelPrices?.[query.fuelType] ?? null;
      const inStock = sellsFuel(p.fuelPrices, p.fuelOutOfStock, query.fuelType);
      const delivers = p.offersMobileService && hasRate(rates, 'fuelDelivery');
      const online = p.isOnline && !!p.lastSeenAt && p.lastSeenAt > staleAfter;
      const name = FUEL_NAME[query.fuelType];

      let unavailableReason: string | null = null;
      if (!delivers) unavailableReason = 'Does not deliver fuel';
      else if (!pricePerLitre) unavailableReason = `Does not sell ${name.toLowerCase()}`;
      else if (!inStock) unavailableReason = `${name} is out of stock`;
      else if (!online) unavailableReason = 'Not taking orders right now';
      else if (distanceM > p.serviceRadiusKm * 1000) unavailableReason = `Delivers within ${p.serviceRadiusKm} km`;
      else if (busy) unavailableReason = 'Busy with another delivery';

      const quote = delivers
        ? quoteJob(
            'fuel_delivery',
            rates,
            p.fuelPrices ?? null,
            quoteContext({ service: 'fuel', pickup: origin, dropoff: null, fuel }, p.location),
            config.billing.currency,
          )
        : null;

      return {
        provider: {
          ...toProviderSummary(p, await photoUrl(storage, p)),
          address: p.address,
          location: p.location!,
          openingHours: p.openingHours,
        },
        distanceM,
        isOnline: online,
        pricePerLitre,
        inStock,
        quote: inStock ? quote : null,
        deliveryRadiusKm: p.serviceRadiusKm,
        available: unavailableReason === null && quote !== null,
        unavailableReason,
      };
    }),
  );

  // Stations that can take the order first, nearest first within each group.
  return options.sort((a, b) => Number(b.available) - Number(a.available) || a.distanceM - b.distanceM);
}
