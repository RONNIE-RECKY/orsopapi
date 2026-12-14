import { randomUUID } from 'node:crypto';
import {
  CATEGORY_CONFIG,
  EDITABLE_PROVIDER_STATUSES,
  type CatalogItemDTO,
  type CatalogItemInput,
  type CatalogItemUpdateInput,
  type LatLng,
  type PresignedUploadDTO,
  type ShopItemDTO,
  type ShopQuery,
} from '@okoa/shared';
import { and, asc, desc, eq, ilike, isNotNull, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { AppContext } from '../../context';
import { pointSql } from '../../db/geography';
import { catalogItems, providers, type CatalogItem, type Provider } from '../../db/schema';
import { AppError, badRequest, conflict, notFound } from '../../lib/errors';
import { photoUrl, ratesOf, toProviderSummary } from '../providers/mappers';

const IMAGE_EXTENSIONS: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png' };

/** Businesses build their shop as soon as they sign up; it goes live once they are verified. */
export class CatalogService {
  constructor(private readonly ctx: AppContext) {}

  async toDTO(item: CatalogItem): Promise<CatalogItemDTO> {
    return {
      id: item.id,
      kind: item.kind,
      category: item.category,
      name: item.name,
      description: item.description,
      brand: item.brand,
      condition: item.condition,
      price: item.price,
      currency: item.currency,
      stock: item.stock,
      inStock: item.stock === null || item.stock > 0,
      vehicleFit: item.vehicleFit,
      durationMinutes: item.durationMinutes,
      fittingPrice: item.fittingPrice,
      photoUrl: item.photoKey ? await this.ctx.storage.signedGetUrl(item.photoKey, 60 * 60) : null,
      isActive: item.isActive,
      createdAt: item.createdAt.toISOString(),
      updatedAt: item.updatedAt.toISOString(),
    };
  }

  /* ---------- Partner side ---------- */

  async listForProvider(providerId: string) {
    const rows = await this.ctx.db
      .select()
      .from(catalogItems)
      .where(and(eq(catalogItems.providerId, providerId), isNull(catalogItems.archivedAt)))
      .orderBy(desc(catalogItems.createdAt));
    return Promise.all(rows.map((r) => this.toDTO(r)));
  }

  private assertEditable(provider: Provider) {
    if (!EDITABLE_PROVIDER_STATUSES.includes(provider.status)) {
      throw conflict('profile_locked', 'Your shop cannot be changed while your profile is under review');
    }
  }

  private async findOwn(provider: Provider, id: string) {
    const item = await this.ctx.db.query.catalogItems.findFirst({
      where: and(eq(catalogItems.id, id), eq(catalogItems.providerId, provider.id), isNull(catalogItems.archivedAt)),
    });
    if (!item) throw notFound('Item');
    return item;
  }

  private async checkPhoto(provider: Provider, key: string | null | undefined) {
    if (!key) return;
    if (!key.startsWith(`catalog/${provider.id}/`)) throw badRequest('This photo does not belong to your shop');
    if (!(await this.ctx.storage.exists(key))) throw badRequest('Upload the photo before saving the item');
  }

  /** Fields that do not apply to the kind of item are cleared rather than rejected. */
  private normalise<T extends Partial<CatalogItemInput>>(kind: CatalogItem['kind'], input: T): T {
    const out = { ...input };
    if (kind === 'service') {
      out.condition = null;
      out.fittingPrice = null;
    }
    if (kind === 'part') out.durationMinutes = null;
    return out;
  }

  async create(provider: Provider, input: CatalogItemInput) {
    this.assertEditable(provider);
    await this.checkPhoto(provider, input.photoKey);
    const [item] = await this.ctx.db
      .insert(catalogItems)
      .values({
        ...this.normalise(input.kind, input),
        providerId: provider.id,
        currency: this.ctx.config.billing.currency,
      })
      .returning();
    return this.toDTO(item!);
  }

  async update(provider: Provider, id: string, input: CatalogItemUpdateInput) {
    this.assertEditable(provider);
    const existing = await this.findOwn(provider, id);
    const kind = input.kind ?? existing.kind;
    const category = input.category ?? existing.category;
    if (CATEGORY_CONFIG[category].kind !== kind) {
      throw new AppError(422, 'validation_failed', 'Pick a category for this kind of item');
    }
    await this.checkPhoto(provider, input.photoKey);
    const [item] = await this.ctx.db
      .update(catalogItems)
      .set(this.normalise(kind, input))
      .where(eq(catalogItems.id, existing.id))
      .returning();
    return this.toDTO(item!);
  }

  async archive(provider: Provider, id: string) {
    const existing = await this.findOwn(provider, id);
    await this.ctx.db
      .update(catalogItems)
      .set({ archivedAt: new Date(), isActive: false })
      .where(eq(catalogItems.id, existing.id));
  }

  async presignPhoto(
    provider: Provider,
    input: { fileName: string; contentType: string; sizeBytes: number },
  ): Promise<PresignedUploadDTO> {
    const key = `catalog/${provider.id}/${randomUUID()}.${IMAGE_EXTENSIONS[input.contentType] ?? 'jpg'}`;
    const signed = await this.ctx.storage.presignPut(key, input.contentType, input.sizeBytes);
    return { key, uploadUrl: signed.url, method: 'PUT', headers: signed.headers, expiresIn: signed.expiresIn };
  }

  /* ---------- Driver side ---------- */

  private async shopItem(
    item: CatalogItem,
    provider: Provider,
    distanceM: number | null,
    photo: string | null,
  ): Promise<ShopItemDTO> {
    const { isActive: _active, createdAt: _created, updatedAt: _updated, ...dto } = await this.toDTO(item);
    return {
      ...dto,
      provider: {
        ...toProviderSummary(provider, photo),
        address: provider.address,
        location: provider.location!,
        distanceM,
        openingHours: provider.openingHours,
        deliveryFee: ratesOf(provider).orderDelivery ?? null,
        deliveryRadiusKm: provider.serviceRadiusKm,
      },
    };
  }

  private visible(): SQL {
    return and(
      eq(catalogItems.isActive, true),
      isNull(catalogItems.archivedAt),
      eq(providers.status, 'approved'),
      isNull(providers.billingOverdueSince),
      isNotNull(providers.location),
    )!;
  }

  /** Parts and services from verified shops near the driver, nearest or cheapest first. */
  async search(q: ShopQuery): Promise<ShopItemDTO[]> {
    const origin = pointSql({ lat: q.lat, lng: q.lng });
    const distance = sql<number>`round(ST_Distance(${providers.location}, ${origin}))::int`;
    const words = (q.q ?? '')
      .replace(/[%_]/g, '')
      .split(/\s+/)
      .filter((w) => w.length > 1)
      .slice(0, 5);

    const rows = await this.ctx.db
      .select({ item: catalogItems, provider: providers, distanceM: distance })
      .from(catalogItems)
      .innerJoin(providers, eq(providers.id, catalogItems.providerId))
      .where(
        and(
          this.visible(),
          q.providerId
            ? eq(catalogItems.providerId, q.providerId)
            : sql`ST_DWithin(${providers.location}, ${origin}, ${q.radiusKm * 1000})`,
          q.kind ? eq(catalogItems.kind, q.kind) : undefined,
          q.category ? eq(catalogItems.category, q.category) : undefined,
          ...words.map((w) => {
            const term = `%${w}%`;
            return or(
              ilike(catalogItems.name, term),
              ilike(catalogItems.brand, term),
              ilike(catalogItems.vehicleFit, term),
              ilike(catalogItems.description, term),
              sql`${catalogItems.category}::text ilike ${term}`,
            );
          }),
        ),
      )
      .orderBy(
        ...(q.sort === 'price' ? [asc(catalogItems.price), asc(distance)] : [asc(distance), asc(catalogItems.price)]),
      )
      .limit(q.limit)
      .offset(q.offset);

    const photos = new Map<string, string | null>();
    for (const { provider } of rows) {
      if (!photos.has(provider.id)) photos.set(provider.id, await photoUrl(this.ctx.storage, provider));
    }
    return Promise.all(
      rows.map(({ item, provider, distanceM }) => this.shopItem(item, provider, distanceM, photos.get(provider.id)!)),
    );
  }

  async item(id: string, origin: LatLng | null): Promise<ShopItemDTO> {
    const distance = origin
      ? sql<number | null>`round(ST_Distance(${providers.location}, ${pointSql(origin)}))::int`
      : sql<number | null>`null`;
    const [row] = await this.ctx.db
      .select({ item: catalogItems, provider: providers, distanceM: distance })
      .from(catalogItems)
      .innerJoin(providers, eq(providers.id, catalogItems.providerId))
      .where(and(eq(catalogItems.id, id), this.visible()));
    if (!row) throw notFound('Item');
    return this.shopItem(row.item, row.provider, row.distanceM, await photoUrl(this.ctx.storage, row.provider));
  }
}
