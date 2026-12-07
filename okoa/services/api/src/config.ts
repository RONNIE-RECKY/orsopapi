import { z } from 'zod';

const list = z
  .string()
  .default('')
  .transform((v) =>
    v
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(4000),
  HOST: z.string().default('0.0.0.0'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32),
  OTP_PEPPER: z.string().min(8),
  PUBLIC_URL: z.url().default('http://localhost:4000'),
  CORS_ORIGINS: list,
  RATE_LIMIT_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),

  SMS_DRIVER: z.enum(['console', 'africastalking']).default('console'),
  AT_USERNAME: z.string().optional(),
  AT_API_KEY: z.string().optional(),
  AT_SENDER_ID: z.string().optional(),

  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  STORAGE_LOCAL_DIR: z.string().default('./.uploads'),
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().default('af-south-1'),
  S3_ENDPOINT: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),

  EXPO_PUSH_ACCESS_TOKEN: z.string().optional(),

  DISPATCH_OFFER_TTL_SECONDS: z.coerce.number().int().min(10).default(45),
  DISPATCH_BATCH_SIZE: z.coerce.number().int().min(1).default(3),
  DISPATCH_SEARCH_TIMEOUT_MINUTES: z.coerce.number().int().min(1).default(10),
  PROVIDER_STALE_SECONDS: z.coerce.number().int().min(30).default(180),
});

export type Config = ReturnType<typeof loadConfig>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  const c = parsed.data;

  if (c.NODE_ENV === 'production') {
    if (c.SMS_DRIVER === 'console') throw new Error('SMS_DRIVER=console is not allowed in production');
    if (c.STORAGE_DRIVER === 'local') throw new Error('STORAGE_DRIVER=local is not allowed in production');
  }
  if (c.SMS_DRIVER === 'africastalking' && !(c.AT_USERNAME && c.AT_API_KEY)) {
    throw new Error('AT_USERNAME and AT_API_KEY are required for the africastalking SMS driver');
  }
  if (c.STORAGE_DRIVER === 's3' && !c.S3_BUCKET) {
    throw new Error('S3_BUCKET is required for the s3 storage driver');
  }

  return {
    env: c.NODE_ENV,
    isProduction: c.NODE_ENV === 'production',
    port: c.PORT,
    host: c.HOST,
    logLevel: c.LOG_LEVEL,
    databaseUrl: c.DATABASE_URL,
    jwtSecret: c.JWT_SECRET,
    otpPepper: c.OTP_PEPPER,
    publicUrl: c.PUBLIC_URL.replace(/\/$/, ''),
    corsOrigins: c.CORS_ORIGINS,
    rateLimitEnabled: c.RATE_LIMIT_ENABLED,
    accessTokenTtl: 15 * 60,
    refreshTokenTtlDays: 30,
    sms: {
      driver: c.SMS_DRIVER,
      username: c.AT_USERNAME,
      apiKey: c.AT_API_KEY,
      senderId: c.AT_SENDER_ID,
    },
    storage: {
      driver: c.STORAGE_DRIVER,
      localDir: c.STORAGE_LOCAL_DIR,
      bucket: c.S3_BUCKET,
      region: c.S3_REGION,
      endpoint: c.S3_ENDPOINT,
      accessKeyId: c.S3_ACCESS_KEY_ID,
      secretAccessKey: c.S3_SECRET_ACCESS_KEY,
    },
    expoPushToken: c.EXPO_PUSH_ACCESS_TOKEN,
    dispatch: {
      offerTtlSeconds: c.DISPATCH_OFFER_TTL_SECONDS,
      batchSize: c.DISPATCH_BATCH_SIZE,
      searchTimeoutMinutes: c.DISPATCH_SEARCH_TIMEOUT_MINUTES,
      providerStaleSeconds: c.PROVIDER_STALE_SECONDS,
      /** Search rings, widened each round until someone is found. */
      radiiKm: [5, 10, 20, 40],
    },
  };
}
