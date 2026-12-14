import {
  defaultJobFor,
  distanceMeters,
  isJobAllowed,
  JOB_TYPE_CONFIG,
  ROAD_DISTANCE_FACTOR,
  type FuelOrder,
  type IssueType,
  type JobType,
  type LatLng,
  type QuoteContext,
  type ServiceKind,
} from '@okoa/shared';
import { and, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import { providers } from '../../db/schema';
import { AppError, badRequest } from '../../lib/errors';

export function resolveJob(service: ServiceKind, issue: IssueType | null, job: JobType | null | undefined): JobType {
  if (!job) return defaultJobFor(service);
  if (!isJobAllowed(service, issue, job)) {
    throw new AppError(422, 'invalid_job', 'That service is not available for this problem');
  }
  return job;
}

/**
 * What a quote depends on besides the provider's prices. For fuel that includes
 * how far the station is from the driver, so pass the station's location.
 */
export function quoteContext(
  request: {
    service: ServiceKind;
    pickup: LatLng;
    dropoff: LatLng | null;
    fuel: FuelOrder | null;
  },
  station?: LatLng | null,
): QuoteContext {
  if (request.service === 'tow') {
    if (!request.dropoff) throw badRequest('Choose where the vehicle should be towed to');
    return { tripMeters: distanceMeters(request.pickup, request.dropoff) * ROAD_DISTANCE_FACTOR };
  }
  if (request.service === 'fuel') {
    if (!request.fuel) throw badRequest('Choose a fuel type and amount');
    return {
      fuel: request.fuel,
      deliveryMeters: station ? distanceMeters(station, request.pickup) * ROAD_DISTANCE_FACTOR : undefined,
    };
  }
  return {};
}

const rate = (column: AnyColumn, key: string) => sql`coalesce((${column}->>${key})::numeric, 0) > 0`;

/** Providers who have set every price the job needs. Nobody is sent a job they have not priced. */
export function pricedFor(job: JobType, fuel: FuelOrder | null): SQL {
  const checks = JOB_TYPE_CONFIG[job].requires.map((key) => rate(providers.rates, key));
  if (job === 'fuel_delivery' && fuel) {
    checks.push(rate(providers.fuelPrices, fuel.fuelType));
    checks.push(sql`not (${fuel.fuelType} = any(${providers.fuelOutOfStock}))`);
  }
  return and(...checks)!;
}
