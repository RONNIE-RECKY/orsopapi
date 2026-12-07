import {
  adminProviderQuerySchema,
  adminRequestQuerySchema,
  documentReviewSchema,
  providerDecisionSchema,
  staffLoginSchema,
} from '@okoa/shared';
import type { FastifyInstance } from 'fastify';
import { parse } from '../../lib/errors';

type IdParams = { Params: { id: string } };

export default async function adminRoutes(app: FastifyInstance) {
  const { admin } = app.services;

  app.post('/auth/login', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (req) => {
    const body = parse(staffLoginSchema, req.body);
    return admin.login(body.email, body.password, req.headers['user-agent']);
  });

  await app.register(async (secured) => {
    secured.addHook('preHandler', app.requireStaff());

    secured.get('/me', async (req) => admin.me(req.user.sub));

    secured.get('/stats', async () => admin.stats());

    secured.get('/providers', async (req) => admin.listProviders(parse(adminProviderQuerySchema, req.query)));

    secured.get<IdParams>('/providers/:id', async (req) => admin.providerDetail(req.params.id));

    secured.post<IdParams>('/providers/:id/decision', async (req) => {
      const body = parse(providerDecisionSchema, req.body);
      return admin.decide(req.user.sub, req.params.id, body.decision, body.reason ?? null);
    });

    secured.post<IdParams>('/documents/:id/review', async (req) => {
      const body = parse(documentReviewSchema, req.body);
      return admin.reviewDocument(req.user.sub, req.params.id, body.decision, body.reason ?? null);
    });

    secured.get('/requests', async (req) => admin.listRequests(parse(adminRequestQuerySchema, req.query)));
  });
}
