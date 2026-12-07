import fastifyJwt from '@fastify/jwt';
import type { StaffRole } from '@okoa/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import { forbidden, unauthorized } from '../lib/errors';

export type TokenPayload = { sub: string; kind: 'user' } | { sub: string; kind: 'staff'; role: StaffRole };

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: TokenPayload;
    user: TokenPayload;
  }
}

type Guard = (req: FastifyRequest, reply: FastifyReply) => Promise<void>;

declare module 'fastify' {
  interface FastifyInstance {
    requireUser: Guard;
    requireStaff: (roles?: StaffRole[]) => Guard;
  }
}

async function verify(req: FastifyRequest) {
  try {
    await req.jwtVerify();
  } catch {
    throw unauthorized('Your session has expired, sign in again');
  }
}

export const authPlugin = fp(async (app: FastifyInstance, opts: { secret: string; accessTtl: number }) => {
  await app.register(fastifyJwt, {
    secret: opts.secret,
    sign: { expiresIn: opts.accessTtl },
  });

  app.decorate('requireUser', async (req: FastifyRequest) => {
    await verify(req);
    if (req.user.kind !== 'user') throw forbidden();
  });

  app.decorate('requireStaff', (roles?: StaffRole[]) => async (req: FastifyRequest) => {
    await verify(req);
    if (req.user.kind !== 'staff') throw forbidden();
    if (roles && !roles.includes(req.user.role)) throw forbidden('Your role cannot perform this action');
  });
});
