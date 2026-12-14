import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import type { Config } from './config';
import type { AppContext } from './context';
import { createDatabase, type Database } from './db/client';
import { AppError } from './lib/errors';
import { pgError } from './lib/pg';
import { ExpoPushNotifier, type PushNotifier } from './lib/push';
import { createSmsSender, type SmsSender } from './lib/sms';
import { createStorage, type Storage } from './lib/storage';
import { AdminService } from './modules/admin/service';
import adminRoutes from './modules/admin/routes';
import { AuthService } from './modules/auth/service';
import { BillingService } from './modules/billing/service';
import authRoutes from './modules/auth/routes';
import meRoutes from './modules/me/routes';
import type { PaymentGateway } from './modules/payments/gateway';
import paymentRoutes from './modules/payments/routes';
import { PaymentService } from './modules/payments/service';
import placeRoutes from './modules/places/routes';
import { ProviderService } from './modules/providers/service';
import providerRoutes from './modules/providers/routes';
import { RequestService } from './modules/requests/service';
import requestRoutes from './modules/requests/routes';
import { CatalogService } from './modules/shop/catalog';
import { OrderService } from './modules/shop/orders';
import { orderRoutes, shopRoutes } from './modules/shop/routes';
import localUploadRoutes from './modules/uploads/routes';
import { authPlugin, type TokenPayload } from './plugins/auth';
import { RealtimeHub } from './realtime/hub';

export interface Services {
  auth: AuthService;
  providers: ProviderService;
  requests: RequestService;
  billing: BillingService;
  payments: PaymentService;
  catalog: CatalogService;
  orders: OrderService;
  admin: AdminService;
}

declare module 'fastify' {
  interface FastifyInstance {
    ctx: AppContext;
    services: Services;
  }
}

export interface BuildOptions {
  config: Config;
  /** Overrides for tests. */
  db?: Database;
  storage?: Storage;
  sms?: SmsSender;
  push?: PushNotifier;
  realtime?: RealtimeHub;
  paymentGateway?: PaymentGateway;
}

const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Secrets and personal details that must never reach the logs, whatever gets logged. */
const REDACT = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  'accessToken',
  'refreshToken',
  'password',
  '*.accessToken',
  '*.refreshToken',
  '*.password',
  '*.phone',
];

export async function buildApp(opts: BuildOptions): Promise<FastifyInstance> {
  const { config } = opts;
  const redact = { paths: REDACT, censor: '[redacted]' };
  const app = Fastify({
    logger:
      config.env === 'development'
        ? { level: config.logLevel, redact, transport: { target: 'pino-pretty', options: { singleLine: true } } }
        : { level: config.env === 'test' ? 'silent' : config.logLevel, redact },
    trustProxy: config.trustProxy,
    bodyLimit: 1024 * 1024,
  });

  let pool: { end(): Promise<void> } | null = null;
  let db = opts.db;
  if (!db) {
    const created = createDatabase(config.databaseUrl);
    db = created.db;
    pool = created.pool;
  }

  const ctx: AppContext = {
    config,
    db,
    log: app.log,
    storage: opts.storage ?? createStorage(config),
    sms: opts.sms ?? createSmsSender(config, app.log),
    push: opts.push ?? new ExpoPushNotifier(db, app.log, config.expoPushToken),
    realtime: opts.realtime ?? new RealtimeHub(),
  };
  app.decorate('ctx', ctx);

  await app.register(helmet, { crossOriginResourcePolicy: { policy: 'cross-origin' } });
  await app.register(cors, {
    origin: config.corsOrigins.length ? config.corsOrigins : !config.isProduction,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
    // Only the console's refresh cookie travels with credentials; it is scoped to its own path.
    credentials: true,
  });
  await app.register(cookie);
  await app.register(authPlugin, {
    secret: config.jwtSecret,
    accessTtl: config.accessTokenTtl,
    issuer: config.jwtIssuer,
    audience: config.jwtAudience,
    isSessionActive: (sid) => app.services.auth.isActive(sid),
  });
  if (config.rateLimitEnabled) {
    // Signed-in callers are counted per account, so people sharing a mobile
    // network's address don't use up each other's allowance. Writes get a
    // tighter allowance than reads.
    const caller = (req: FastifyRequest) => {
      const header = req.headers.authorization;
      if (header?.startsWith('Bearer ')) {
        try {
          return `u:${app.jwt.verify<TokenPayload>(header.slice(7)).sub}`;
        } catch {
          // Fall through to the address for anything that isn't a valid token.
        }
      }
      return `ip:${req.ip}`;
    };
    await app.register(rateLimit, {
      global: true,
      timeWindow: '1 minute',
      keyGenerator: (req) => `${caller(req)}:${WRITES.has(req.method) ? 'w' : 'r'}`,
      max: (req, key) => {
        if (!WRITES.has(req.method)) return 300;
        return key.startsWith('u:') ? 60 : 120;
      },
    });
  }

  const auth = new AuthService(ctx, (payload) => app.jwt.sign(payload));
  const payments = new PaymentService(ctx, opts.paymentGateway);
  const billing = new BillingService(ctx, payments);
  const orders = new OrderService(ctx, billing, payments);
  const services: Services = {
    auth,
    providers: new ProviderService(ctx),
    requests: new RequestService(ctx, billing, payments),
    billing,
    payments,
    catalog: new CatalogService(ctx),
    orders,
    admin: new AdminService(ctx, auth, billing, orders),
  };
  app.decorate('services', services);

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof AppError) {
      return reply.code(err.statusCode).send({ error: { code: err.code, message: err.message, details: err.details } });
    }
    const pg = pgError(err);
    if (pg?.code === '22P02') {
      return reply.code(404).send({ error: { code: 'not_found', message: 'Resource not found' } });
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) {
      const code = status === 429 ? 'rate_limited' : status === 413 ? 'too_large' : 'bad_request';
      return reply.code(status).send({ error: { code, message: (err as Error).message } });
    }
    req.log.error({ err }, 'unhandled error');
    return reply.code(500).send({ error: { code: 'internal', message: 'Something went wrong on our side' } });
  });

  app.setNotFoundHandler((_req, reply) =>
    reply.code(404).send({ error: { code: 'not_found', message: 'Route not found' } }),
  );

  app.get('/health', async () => {
    await ctx.db.execute('select 1');
    return { ok: true };
  });

  await app.register(authRoutes, { prefix: '/v1/auth' });
  await app.register(meRoutes, { prefix: '/v1/me' });
  await app.register(placeRoutes, { prefix: '/v1/places' });
  await app.register(requestRoutes, { prefix: '/v1/requests' });
  await app.register(shopRoutes, { prefix: '/v1/shop' });
  await app.register(orderRoutes, { prefix: '/v1/orders' });
  await app.register(paymentRoutes, { prefix: '/v1/payments' });
  await app.register(providerRoutes, { prefix: '/v1/provider' });
  await app.register(adminRoutes, { prefix: '/v1/admin' });
  await app.register(localUploadRoutes, { prefix: '/uploads/local' });

  app.addHook('onClose', async () => {
    services.requests.dispatcher.stop();
    services.billing.stop();
    services.orders.stop();
    services.payments.stop();
    await pool?.end();
  });

  return app;
}
