import {
  cancelSchema,
  createRequestSchema,
  estimateRequestSchema,
  fuelStationsQuerySchema,
  payRequestSchema,
  rateSchema,
  retryPaymentSchema,
} from '@okoa/shared';
import type { FastifyInstance } from 'fastify';
import { parse } from '../../lib/errors';

type IdParams = { Params: { id: string } };

export default async function requestRoutes(app: FastifyInstance) {
  const { requests } = app.services;
  app.addHook('preHandler', app.requireUser);

  app.post('/estimate', async (req) => requests.estimate(parse(estimateRequestSchema, req.body)));

  app.get('/fuel-stations', async (req) => requests.fuelStations(parse(fuelStationsQuerySchema, req.query)));

  app.post('/', async (req, reply) => {
    const body = parse(createRequestSchema, req.body);
    return reply.code(201).send(await requests.create(req.user.sub, body));
  });

  app.get<{ Querystring: { scope?: string } }>('/', async (req) =>
    requests.listForCustomer(req.user.sub, req.query.scope === 'active' ? 'active' : 'history'),
  );

  app.get<IdParams>('/:id', async (req) => requests.getForCustomer(req.user.sub, req.params.id));

  app.post<IdParams>('/:id/cancel', async (req) => {
    const body = parse(cancelSchema, req.body);
    return requests.cancelByCustomer(req.user.sub, req.params.id, body.reason ?? null);
  });

  app.post<IdParams>('/:id/service-fee', async (req) => {
    const body = parse(retryPaymentSchema, req.body ?? {});
    return requests.retryCustomerFee(req.user.sub, req.params.id, body.phone);
  });

  app.post<IdParams>('/:id/pay', async (req) => {
    const body = parse(payRequestSchema, req.body);
    return requests.payBill(req.user.sub, req.params.id, body);
  });

  app.post<IdParams>('/:id/rate', async (req) => {
    const body = parse(rateSchema, req.body);
    return requests.rate(req.user.sub, req.params.id, body.score, body.comment ?? null);
  });
}
