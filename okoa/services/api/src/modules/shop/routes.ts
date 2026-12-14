import { cancelSchema, createOrderSchema, retryPaymentSchema, shopQuerySchema } from '@okoa/shared';
import type { FastifyInstance } from 'fastify';
import { parse } from '../../lib/errors';

type IdParams = { Params: { id: string } };

/** Browsing parts and services from verified shops near the driver. */
export async function shopRoutes(app: FastifyInstance) {
  const { catalog } = app.services;
  app.addHook('preHandler', app.requireUser);

  app.get('/items', async (req) => catalog.search(parse(shopQuerySchema, req.query)));

  app.get<IdParams & { Querystring: { lat?: string; lng?: string } }>('/items/:id', async (req) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const origin = Number.isFinite(lat) && Number.isFinite(lng) && req.query.lat && req.query.lng ? { lat, lng } : null;
    return catalog.item(req.params.id, origin);
  });
}

export async function orderRoutes(app: FastifyInstance) {
  const { orders } = app.services;
  app.addHook('preHandler', app.requireUser);

  app.post('/', async (req, reply) => {
    const body = parse(createOrderSchema, req.body);
    return reply.code(201).send(await orders.create(req.user.sub, body));
  });

  app.get<{ Querystring: { scope?: string } }>('/', async (req) =>
    orders.listForCustomer(req.user.sub, req.query.scope === 'open' ? 'open' : 'history'),
  );

  app.get<IdParams>('/:id', async (req) => orders.getForCustomer(req.user.sub, req.params.id));

  app.post<IdParams>('/:id/cancel', async (req) => {
    const body = parse(cancelSchema, req.body);
    return orders.cancelByCustomer(req.user.sub, req.params.id, body.reason ?? null);
  });

  app.post<IdParams>('/:id/pay', async (req) => {
    const body = parse(retryPaymentSchema, req.body ?? {});
    return orders.retryPayment(req.user.sub, req.params.id, body.phone);
  });
}
