import type { FastifyInstance } from 'fastify';

export default async function paymentRoutes(app: FastifyInstance) {
  const { payments } = app.services;

  app.get<{ Params: { id: string } }>('/:id', { preHandler: app.requireUser }, async (req) =>
    payments.getForUser(req.user.sub, req.params.id),
  );

  /**
   * MTN calls back when a payment request is approved or declined. Whatever
   * the body says, the outcome is read from MTN itself before anything changes.
   */
  const mtnCallback = async (req: { body: unknown; headers: Record<string, unknown> }) => {
    const body = (req.body ?? {}) as { referenceId?: unknown; externalId?: unknown };
    const header = req.headers['x-reference-id'];
    const externalRef =
      typeof body.referenceId === 'string' ? body.referenceId : typeof header === 'string' ? header : undefined;
    const reference = typeof body.externalId === 'string' ? body.externalId : undefined;
    await payments.onCallback({ externalRef, reference });
    return { ok: true };
  };
  app.post('/callbacks/mtn', mtnCallback);
  app.put('/callbacks/mtn', mtnCallback);
}
