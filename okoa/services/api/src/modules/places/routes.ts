import { nearbyQuerySchema, type PlaceDetailDTO, type PlaceDTO } from '@okoa/shared';
import { and, desc, eq, ilike, isNotNull, or, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../../context';
import { pointSql } from '../../db/geography';
import { catalogItems, providers, ratings, users, type Provider } from '../../db/schema';
import { notFound, parse } from '../../lib/errors';
import { photoUrl, ratesOf, toProviderSummary } from '../providers/mappers';

const ONLINE_WINDOW_MS = 3 * 60 * 1000;

const catalogCount = sql<number>`(select count(*) from ${catalogItems} i where i.provider_id = ${providers.id} and i.is_active and i.archived_at is null)::int`;

async function toPlace(ctx: AppContext, p: Provider, distanceM: number, items: number): Promise<PlaceDTO> {
  return {
    ...toProviderSummary(p, await photoUrl(ctx.storage, p)),
    description: p.description,
    address: p.address,
    location: p.location!,
    distanceM,
    openingHours: p.openingHours,
    services: p.services,
    isOnline: p.isOnline && !!p.lastSeenAt && Date.now() - p.lastSeenAt.getTime() < ONLINE_WINDOW_MS,
    offersMobileService: p.offersMobileService,
    fuelPrices: p.fuelPrices ?? null,
    fuelOutOfStock: p.fuelOutOfStock,
    rates: ratesOf(p),
    catalogCount: items,
  };
}

export default async function placeRoutes(app: FastifyInstance) {
  const { ctx } = app;
  app.addHook('preHandler', app.requireUser);

  /** Verified businesses of one type near a point, nearest first. */
  app.get('/', async (req) => {
    const query = parse(nearbyQuerySchema, req.query);
    const origin = pointSql({ lat: query.lat, lng: query.lng });
    const search = query.q ? `%${query.q.replace(/[%_]/g, '')}%` : null;

    const rows = await ctx.db
      .select({
        provider: providers,
        distanceM: sql<number>`round(ST_Distance(${providers.location}, ${origin}))::int`,
        items: catalogCount,
      })
      .from(providers)
      .where(
        and(
          eq(providers.status, 'approved'),
          eq(providers.type, query.type),
          isNotNull(providers.location),
          sql`ST_DWithin(${providers.location}, ${origin}, ${query.radiusKm * 1000})`,
          search
            ? or(
                ilike(providers.businessName, search),
                sql`array_to_string(${providers.services}, ' ') ilike ${search}`,
                ilike(providers.address, search),
              )
            : undefined,
        ),
      )
      .orderBy(sql`${providers.location} <-> ${origin}`)
      .limit(query.limit);

    return Promise.all(rows.map((r) => toPlace(ctx, r.provider, r.distanceM, r.items)));
  });

  app.get<{ Params: { id: string }; Querystring: { lat?: string; lng?: string } }>('/:id', async (req) => {
    const provider = await ctx.db.query.providers.findFirst({
      where: and(eq(providers.id, req.params.id), eq(providers.status, 'approved')),
    });
    if (!provider?.location) throw notFound('Place');

    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    let distanceM = 0;
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      const [row] = await ctx.db
        .select({ d: sql<number>`round(ST_Distance(${providers.location}, ${pointSql({ lat, lng })}))::int` })
        .from(providers)
        .where(eq(providers.id, provider.id));
      distanceM = row?.d ?? 0;
    }

    const [counted] = await ctx.db.select({ items: catalogCount }).from(providers).where(eq(providers.id, provider.id));

    const reviews = await ctx.db
      .select({
        id: ratings.id,
        score: ratings.score,
        comment: ratings.comment,
        createdAt: ratings.createdAt,
        authorName: users.fullName,
      })
      .from(ratings)
      .innerJoin(users, eq(users.id, ratings.customerId))
      .where(eq(ratings.providerId, provider.id))
      .orderBy(desc(ratings.createdAt))
      .limit(20);

    const detail: PlaceDetailDTO = {
      ...(await toPlace(ctx, provider, distanceM, counted?.items ?? 0)),
      reviews: reviews.map((r) => ({
        id: r.id,
        score: r.score,
        comment: r.comment,
        createdAt: r.createdAt.toISOString(),
        authorName: r.authorName?.split(' ')[0] ?? 'Driver',
      })),
    };
    return detail;
  });
}
