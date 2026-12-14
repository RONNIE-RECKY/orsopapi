import { locationPingSchema } from '@okoa/shared';
import type { FastifyInstance } from 'fastify';
import { Server } from 'socket.io';
import type { TokenPayload } from '../plugins/auth';
import { rooms, type IoServer } from './hub';

/**
 * Socket.IO carries offers, job updates and live location. Clients authenticate
 * with the same access token as the REST API and say which app they are, since
 * one person can be both a driver and a provider.
 */
export function attachSocketServer(app: FastifyInstance) {
  const { ctx, services } = app;

  const io: IoServer = new Server(app.server, {
    path: '/realtime',
    cors: { origin: ctx.config.corsOrigins.length ? ctx.config.corsOrigins : true },
    pingInterval: 20_000,
    pingTimeout: 20_000,
  });

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (typeof token !== 'string') return next(new Error('unauthorized'));
      const payload = app.jwt.verify<TokenPayload>(token);
      if (payload.kind !== 'user' || !(await services.auth.isActive(payload.sid))) {
        return next(new Error('unauthorized'));
      }

      const appName = socket.handshake.auth?.app === 'provider' ? 'provider' : 'driver';
      const provider = appName === 'provider' ? await services.providers.findByOwner(payload.sub) : undefined;
      socket.data = { userId: payload.sub, providerId: provider?.id ?? null, sid: payload.sid };
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const { userId, providerId, sid } = socket.data;
    void socket.join([rooms.user(userId), rooms.session(sid)]);
    if (providerId) void socket.join(rooms.provider(providerId));

    socket.on('location:update', async (raw) => {
      const ping = locationPingSchema.safeParse(raw);
      if (!ping.success) return;
      try {
        if (providerId) await services.providers.recordLiveLocation(providerId, ping.data);
        else await services.requests.recordCustomerLocation(userId, ping.data);
      } catch (err) {
        ctx.log.warn({ err, userId }, 'failed to record location ping');
      }
    });

    socket.on('request:watch', async (requestId, ack) => {
      const ok =
        typeof requestId === 'string' &&
        (await services.requests.isParticipant(requestId, userId, providerId).catch(() => false));
      if (ok) await socket.join(rooms.request(requestId));
      ack?.(ok);
    });
  });

  ctx.realtime.attach(io);
  app.addHook('onClose', async () => {
    await io.close();
  });
  return io;
}
