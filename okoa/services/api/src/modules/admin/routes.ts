import {
  adminBillingQuerySchema,
  adminMobilePaymentQuerySchema,
  adminOrderQuerySchema,
  adminPaymentDecisionSchema,
  adminPaymentSchema,
  adminPayoutSchema,
  adminProviderQuerySchema,
  adminRefundSchema,
  adminRequestQuerySchema,
  documentReviewSchema,
  providerDecisionSchema,
  staffLoginSchema,
} from '@okoa/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { parse } from '../../lib/errors';

const adjustmentSchema = z.object({
  amount: z
    .number()
    .int()
    .min(-50_000_000)
    .max(50_000_000)
    .refine((v) => v !== 0, 'Enter an amount'),
  description: z.string().trim().min(3).max(120),
});

type IdParams = { Params: { id: string } };

export default async function adminRoutes(app: FastifyInstance) {
  const { admin, billing, orders, payments } = app.services;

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

    secured.get('/orders', async (req) => orders.listForAdmin(parse(adminOrderQuerySchema, req.query)));

    secured.get('/live', async () => admin.live());

    /* ---------- Billing ---------- */

    secured.get('/billing/overview', async () => billing.overview());

    secured.get('/billing/accounts', async (req) => billing.accounts(parse(adminBillingQuerySchema, req.query)));

    secured.get<IdParams>('/billing/providers/:id', async (req) => billing.summaryFor(req.params.id));

    secured.post<IdParams>('/billing/providers/:id/payments', async (req) => {
      const body = parse(adminPaymentSchema, req.body);
      return billing.recordPayment(req.user.sub, req.params.id, body);
    });

    secured.post<IdParams>('/billing/payments/:id/decision', async (req) => {
      const body = parse(adminPaymentDecisionSchema, req.body);
      return billing.decidePayment(req.user.sub, req.params.id, body.decision, body.note ?? null);
    });

    secured.post<IdParams>(
      '/billing/providers/:id/adjustments',
      { preHandler: app.requireStaff(['admin']) },
      async (req) => {
        const body = parse(adjustmentSchema, req.body);
        return billing.adjust(req.user.sub, req.params.id, body.amount, body.description);
      },
    );

    secured.post<IdParams>('/billing/providers/:id/payouts', async (req) => {
      const body = parse(adminPayoutSchema, req.body);
      return billing.recordPayout(req.user.sub, req.params.id, body);
    });

    /* ---------- Payments made in the app ---------- */

    secured.get('/mobile-payments', async (req) =>
      payments.listForAdmin(parse(adminMobilePaymentQuerySchema, req.query)),
    );

    secured.post<IdParams>('/mobile-payments/:id/refunded', async (req) => {
      const body = parse(adminRefundSchema, req.body);
      return payments.markRefunded(req.user.sub, req.params.id, body.reference);
    });
  });
}
