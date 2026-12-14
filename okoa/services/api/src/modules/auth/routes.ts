import { otpRequestSchema, otpVerifySchema, refreshSchema } from '@okoa/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { parse } from '../../lib/errors';
import type { ClientInfo } from '../../lib/device';

export const DEVICE_HEADER = 'x-okoa-device';

export function clientInfo(req: FastifyRequest): ClientInfo {
  const device = req.headers[DEVICE_HEADER];
  return { userAgent: req.headers['user-agent'], device: typeof device === 'string' ? device : undefined };
}

type IdParams = { Params: { id: string } };

export default async function authRoutes(app: FastifyInstance) {
  const { auth } = app.services;

  app.post('/otp/request', { config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } }, async (req) => {
    const body = parse(otpRequestSchema, req.body);
    return auth.requestOtp(body.phone);
  });

  app.post('/otp/verify', { config: { rateLimit: { max: 20, timeWindow: '10 minutes' } } }, async (req) => {
    const body = parse(otpVerifySchema, req.body);
    return auth.verifyOtp(body.phone, body.code, clientInfo(req));
  });

  app.post('/refresh', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const { refreshToken } = parse(refreshSchema, req.body);
    const { accessToken, refreshToken: next, expiresIn } = await auth.refresh(refreshToken, 'user', clientInfo(req));
    return { accessToken, refreshToken: next, expiresIn };
  });

  app.post('/logout', async (req, reply) => {
    const { refreshToken } = parse(refreshSchema, req.body);
    await auth.logout(refreshToken);
    return reply.code(204).send();
  });

  /* ---------- Where you're signed in ---------- */

  app.get('/sessions', { preHandler: app.requireSignedIn }, async (req) => auth.listDevices(req.user, req.user.sid));

  app.delete<IdParams>('/sessions/:id', { preHandler: app.requireSignedIn }, async (req, reply) => {
    await auth.signOutDevice(req.user, req.params.id);
    return reply.code(204).send();
  });

  app.post('/sessions/sign-out-others', { preHandler: app.requireSignedIn }, async (req) => ({
    signedOut: await auth.signOutEverywhere(req.user.sub, req.user.sid),
  }));
}
