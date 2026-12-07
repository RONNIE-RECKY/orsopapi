import { otpRequestSchema, otpVerifySchema, refreshSchema } from '@okoa/shared';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { staff, users } from '../../db/schema';
import { parse } from '../../lib/errors';
import type { TokenPayload } from '../../plugins/auth';

export default async function authRoutes(app: FastifyInstance) {
  const { auth } = app.services;

  const otpLimit = { config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } };

  app.post('/otp/request', otpLimit, async (req) => {
    const body = parse(otpRequestSchema, req.body);
    return auth.requestOtp(body.phone);
  });

  app.post('/otp/verify', otpLimit, async (req) => {
    const body = parse(otpVerifySchema, req.body);
    return auth.verifyOtp(body.phone, body.code, req.headers['user-agent']);
  });

  app.post('/refresh', async (req) => {
    const { refreshToken } = parse(refreshSchema, req.body);
    return auth.refresh(
      refreshToken,
      async (kind, id): Promise<TokenPayload | null> => {
        if (kind === 'user') {
          const user = await app.ctx.db.query.users.findFirst({ where: eq(users.id, id) });
          return user && !user.blockedAt ? { sub: id, kind: 'user' } : null;
        }
        const member = await app.ctx.db.query.staff.findFirst({ where: eq(staff.id, id) });
        return member && !member.disabledAt ? { sub: id, kind: 'staff', role: member.role } : null;
      },
      req.headers['user-agent'],
    );
  });

  app.post('/logout', async (req, reply) => {
    const { refreshToken } = parse(refreshSchema, req.body);
    await auth.logout(refreshToken);
    return reply.code(204).send();
  });
}
