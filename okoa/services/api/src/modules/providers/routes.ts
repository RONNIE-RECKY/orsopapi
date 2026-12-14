import {
  advanceJobSchema,
  availabilitySchema,
  billingPaySchema,
  billSchema,
  cancelSchema,
  catalogItemSchema,
  catalogItemUpdateSchema,
  documentSubmitSchema,
  imagePresignSchema,
  locationPingSchema,
  orderStatusSchema,
  presignSchema,
  providerCreateSchema,
  providerUpdateSchema,
} from '@okoa/shared';
import type { FastifyInstance } from 'fastify';
import { parse } from '../../lib/errors';

type IdParams = { Params: { id: string } };

export default async function providerRoutes(app: FastifyInstance) {
  const { providers, requests, catalog, orders, billing } = app.services;
  app.addHook('preHandler', app.requireUser);

  app.get('/', async (req) => ({ provider: await providers.profileForOwner(req.user.sub) }));

  app.post('/', async (req, reply) => {
    const body = parse(providerCreateSchema, req.body);
    return reply.code(201).send(await providers.create(req.user.sub, body));
  });

  app.patch('/', async (req) => providers.update(req.user.sub, parse(providerUpdateSchema, req.body)));

  app.post('/documents/presign', async (req) =>
    providers.presignDocumentUpload(req.user.sub, parse(presignSchema, req.body)),
  );

  app.post('/documents', async (req) => providers.addDocument(req.user.sub, parse(documentSubmitSchema, req.body)));

  app.post('/submit', async (req) => providers.submit(req.user.sub));

  app.post('/availability', async (req) => {
    const body = parse(availabilitySchema, req.body);
    return providers.setAvailability(req.user.sub, body.online, body.location);
  });

  app.post('/location', async (req, reply) => {
    const ping = parse(locationPingSchema, req.body);
    const provider = await providers.requireByOwner(req.user.sub);
    await providers.recordLiveLocation(provider.id, ping);
    return reply.code(204).send();
  });

  app.get('/stats', async (req) => providers.stats(req.user.sub));

  /* ---------- Offers and jobs ---------- */

  app.get('/offers', async (req) => {
    const provider = await providers.requireByOwner(req.user.sub);
    return requests.pendingOffers(provider.id);
  });

  app.post<IdParams>('/offers/:id/accept', async (req) => {
    const provider = await providers.requireByOwner(req.user.sub);
    return requests.acceptOffer(provider.id, req.params.id);
  });

  app.post<IdParams>('/offers/:id/decline', async (req, reply) => {
    const provider = await providers.requireByOwner(req.user.sub);
    await requests.declineOffer(provider.id, req.params.id);
    return reply.code(204).send();
  });

  app.get<{ Querystring: { scope?: string } }>('/jobs', async (req) => {
    const provider = await providers.requireByOwner(req.user.sub);
    return requests.listForProvider(provider.id, req.query.scope === 'active' ? 'active' : 'history');
  });

  app.get<IdParams>('/jobs/:id', async (req) => {
    const provider = await providers.requireByOwner(req.user.sub);
    return requests.getForProvider(provider.id, req.params.id);
  });

  app.post<IdParams>('/jobs/:id/status', async (req) => {
    const body = parse(advanceJobSchema, req.body);
    const provider = await providers.requireByOwner(req.user.sub);
    return requests.advance(provider.id, req.params.id, body.status);
  });

  app.post<IdParams>('/jobs/:id/bill', async (req) => {
    const body = parse(billSchema, req.body ?? {});
    const provider = await providers.requireByOwner(req.user.sub);
    return requests.sendBill(provider.id, req.params.id, body.repair);
  });

  app.post<IdParams>('/jobs/:id/cash', async (req) => {
    const provider = await providers.requireByOwner(req.user.sub);
    return requests.confirmCash(provider.id, req.params.id);
  });

  app.post<IdParams>('/jobs/:id/cancel', async (req) => {
    const body = parse(cancelSchema, req.body);
    const provider = await providers.requireByOwner(req.user.sub);
    return requests.cancelByProvider(provider.id, req.params.id, body.reason ?? null);
  });

  /* ---------- Shop catalog ---------- */

  app.get('/catalog', async (req) => {
    const provider = await providers.requireByOwner(req.user.sub);
    return catalog.listForProvider(provider.id);
  });

  app.post('/catalog', async (req, reply) => {
    const body = parse(catalogItemSchema, req.body);
    const provider = await providers.requireByOwner(req.user.sub);
    return reply.code(201).send(await catalog.create(provider, body));
  });

  app.post('/catalog/photos/presign', async (req) => {
    const body = parse(imagePresignSchema, req.body);
    const provider = await providers.requireByOwner(req.user.sub);
    return catalog.presignPhoto(provider, body);
  });

  app.patch<IdParams>('/catalog/:id', async (req) => {
    const body = parse(catalogItemUpdateSchema, req.body);
    const provider = await providers.requireByOwner(req.user.sub);
    return catalog.update(provider, req.params.id, body);
  });

  app.delete<IdParams>('/catalog/:id', async (req, reply) => {
    const provider = await providers.requireByOwner(req.user.sub);
    await catalog.archive(provider, req.params.id);
    return reply.code(204).send();
  });

  /* ---------- Shop orders ---------- */

  app.get<{ Querystring: { scope?: string } }>('/orders', async (req) => {
    const provider = await providers.requireByOwner(req.user.sub);
    return orders.listForProvider(provider.id, req.query.scope === 'history' ? 'history' : 'open');
  });

  app.get<IdParams>('/orders/:id', async (req) => {
    const provider = await providers.requireByOwner(req.user.sub);
    return orders.getForProvider(provider.id, req.params.id);
  });

  app.post<IdParams>('/orders/:id/status', async (req) => {
    const body = parse(orderStatusSchema, req.body);
    const provider = await providers.requireByOwner(req.user.sub);
    return orders.advance(provider.id, req.params.id, body);
  });

  /* ---------- Billing ---------- */

  app.get('/billing', async (req) => billing.summary(await providers.requireByOwner(req.user.sub)));

  app.post('/billing/pay', async (req) => {
    const body = parse(billingPaySchema, req.body);
    const provider = await providers.requireByOwner(req.user.sub);
    return billing.pay(provider, body.amount, body.phone);
  });
}
