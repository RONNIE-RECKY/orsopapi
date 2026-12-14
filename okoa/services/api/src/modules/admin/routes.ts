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
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { forbidden, parse, unauthorized } from '../../lib/errors';
import { clientInfo } from '../auth/routes';

/**
 * The console's refresh token lives in an httpOnly cookie that only these
 * routes receive, so page scripts never see it. The custom header forces a
 * CORS preflight, which keeps other sites from driving these routes.
 */
const SESSION_COOKIE = 'okoa_console';
const COOKIE_PATH = '/v1/admin/auth';
const CONSOLE_HEADER = 'x-okoa-console';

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

  const { config } = app.ctx;

  const fromConsole = async (req: FastifyRequest) => {
    if (req.headers[CONSOLE_HEADER] !== '1') throw forbidden('Sign in from the Okoa console');
  };
  const keepSession = (reply: FastifyReply, refreshToken: string) =>
    reply.setCookie(SESSION_COOKIE, refreshToken, {
      httpOnly: true,
      secure: config.isProduction || config.publicUrl.startsWith('https://'),
      sameSite: 'strict',
      path: COOKIE_PATH,
      maxAge: config.consoleSessionDays * 86_400,
    });
  const dropSession = (reply: FastifyReply) => reply.clearCookie(SESSION_COOKIE, { path: COOKIE_PATH });

  app.post(
    '/auth/login',
    { preHandler: fromConsole, config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } },
    async (req, reply) => {
      const body = parse(staffLoginSchema, req.body);
      const { session, refreshToken } = await admin.login(body.email, body.password, clientInfo(req));
      keepSession(reply, refreshToken);
      return session;
    },
  );

  app.post('/auth/refresh', { preHandler: fromConsole }, async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (!token) throw unauthorized();
    try {
      const { session, refreshToken } = await admin.refreshSession(token, clientInfo(req));
      keepSession(reply, refreshToken);
      return session;
    } catch (err) {
      dropSession(reply);
      throw err;
    }
  });

  app.post('/auth/logout', { preHandler: fromConsole }, async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (token) await app.services.auth.logout(token);
    dropSession(reply);
    return reply.code(204).send();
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
