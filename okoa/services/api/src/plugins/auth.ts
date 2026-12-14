import fastifyJwt from '@fastify/jwt';
import type { StaffRole } from '@okoa/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import { forbidden, unauthorized } from '../lib/errors';

export type Subject = { sub: string; kind: 'user' } | { sub: string; kind: 'staff'; role: StaffRole };

/** `sid` names the sign-in (session family) the token was issued for. */
export type TokenPayload = Subject & { sid: string };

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
    requireSignedIn: Guard;
  }
}

export interface AuthOptions {
  secret: string;
  accessTtl: number;
  issuer: string;
  audience: string;
  /** Whether the sign-in a token belongs to is still live. */
  isSessionActive(sid: string): Promise<boolean>;
}

/**
 * Short-lived HS256 access tokens carry the subject, whether it is a user or a
 * staff member, and the sign-in they belong to. Issuer and audience are pinned
 * so tokens minted for another environment or service are refused, and a token
 * stops working as soon as its sign-in is revoked rather than when it expires.
 */
export const authPlugin = fp(async (app: FastifyInstance, opts: AuthOptions) => {
  await app.register(fastifyJwt, {
    secret: opts.secret,
    sign: { algorithm: 'HS256', expiresIn: opts.accessTtl, iss: opts.issuer, aud: opts.audience },
    verify: { algorithms: ['HS256'], allowedIss: opts.issuer, allowedAud: opts.audience },
  });

  async function verify(req: FastifyRequest) {
    try {
      await req.jwtVerify();
    } catch {
      throw unauthorized('Your session has expired, sign in again');
    }
    if (typeof req.user.sid !== 'string' || !(await opts.isSessionActive(req.user.sid))) {
      throw unauthorized('You were signed out on this device, sign in again');
    }
  }

  app.decorate('requireSignedIn', verify);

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
