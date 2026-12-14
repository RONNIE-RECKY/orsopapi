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
  JWT_ISSUER: z.string().min(1).default('okoa-api'),
  JWT_AUDIENCE: z.string().min(1).default('okoa-apps'),
  OTP_PEPPER: z.string().min(8),
  PUBLIC_URL: z.url().default('http://localhost:4000'),
  CORS_ORIGINS: list,
  RATE_LIMIT_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  /**
   * Which proxies may set X-Forwarded-For: "false" (none, the default), a hop
   * count such as "1" for one load balancer, or a list of addresses/CIDRs.
   * Trusting every proxy would let anyone pick their own IP and dodge rate limits.
   */
  TRUST_PROXY: z.string().default('false'),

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

  BILLING_CURRENCY: z.string().length(3).default('UGX'),
  BILLING_MONTHLY_FEE: z.coerce.number().int().min(0).default(50_000),
  BILLING_SERVICE_FEE_PERCENT: z.coerce.number().min(0).max(50).default(10),
  BILLING_ORDER_FEE_PERCENT: z.coerce.number().min(0).max(50).default(5),
  BILLING_TRIAL_DAYS: z.coerce.number().int().min(0).max(365).default(30),
  BILLING_GRACE_DAYS: z.coerce.number().int().min(1).max(90).default(14),
  BILLING_PAIRING_FEE: z.coerce.number().int().min(0).default(5_000),
  BILLING_CUSTOMER_SERVICE_FEE: z.coerce.number().int().min(0).default(3_000),

  PAYMENTS_DRIVER: z.enum(['sandbox', 'manual', 'mtn_momo']).default('sandbox'),
  PAYMENTS_MERCHANT_CODE: z.string().optional(),
  PAYMENTS_SANDBOX_DELAY_MS: z.coerce.number().int().min(0).max(60_000).default(0),
  PAYMENTS_TIMEOUT_MINUTES: z.coerce.number().int().min(1).max(60).default(5),

  MOMO_BASE_URL: z.url().default('https://sandbox.momodeveloper.mtn.com'),
  MOMO_TARGET_ENVIRONMENT: z.string().default('sandbox'),
  MOMO_SUBSCRIPTION_KEY: z.string().optional(),
  MOMO_API_USER: z.string().optional(),
  MOMO_API_KEY: z.string().optional(),
  /** The MTN sandbox only accepts EUR; production uses the local currency. */
  MOMO_CURRENCY: z.string().length(3).optional(),
  MOMO_CALLBACKS: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});

export type Config = ReturnType<typeof loadConfig>;

function trustProxy(raw: string): boolean | string[] | ((address: string, hop: number) => boolean) {
  const value = raw.trim();
  if (value === '' || value === 'false') return false;
  if (value === 'true') {
    throw new Error('TRUST_PROXY=true trusts any client to set its own IP; give a hop count or proxy addresses');
  }
  if (/^\d+$/.test(value)) {
    const hops = Number(value);
    return (_address, hop) => hop < hops;
  }
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  const c = parsed.data;

  if (c.NODE_ENV === 'production') {
    if (/change-me/.test(c.JWT_SECRET) || /change-me/.test(c.OTP_PEPPER)) {
      throw new Error('JWT_SECRET and OTP_PEPPER still have their example values; generate real secrets');
    }
    if (c.OTP_PEPPER.length < 32) throw new Error('OTP_PEPPER must be at least 32 characters in production');
    if (c.SMS_DRIVER === 'console') throw new Error('SMS_DRIVER=console is not allowed in production');
    if (c.STORAGE_DRIVER === 'local') throw new Error('STORAGE_DRIVER=local is not allowed in production');
    if (c.PAYMENTS_DRIVER === 'sandbox') throw new Error('PAYMENTS_DRIVER=sandbox is not allowed in production');
  }
  if (c.PAYMENTS_DRIVER === 'manual' && !c.PAYMENTS_MERCHANT_CODE) {
    throw new Error('PAYMENTS_MERCHANT_CODE is required for the manual payments driver');
  }
  if (c.PAYMENTS_DRIVER === 'mtn_momo' && !(c.MOMO_SUBSCRIPTION_KEY && c.MOMO_API_USER && c.MOMO_API_KEY)) {
    throw new Error(
      'MOMO_SUBSCRIPTION_KEY, MOMO_API_USER and MOMO_API_KEY are required for the mtn_momo payments driver',
    );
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
    jwtIssuer: c.JWT_ISSUER,
    jwtAudience: c.JWT_AUDIENCE,
    otpPepper: c.OTP_PEPPER,
    publicUrl: c.PUBLIC_URL.replace(/\/$/, ''),
    corsOrigins: c.CORS_ORIGINS,
    rateLimitEnabled: c.RATE_LIMIT_ENABLED,
    trustProxy: trustProxy(c.TRUST_PROXY),
    accessTokenTtl: 15 * 60,
    refreshTokenTtlDays: 30,
    /** Console sign-ins last a working week; drivers and partners stay signed in for a month. */
    consoleSessionDays: 7,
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
    billing: {
      currency: c.BILLING_CURRENCY,
      monthlyFee: c.BILLING_MONTHLY_FEE,
      serviceFeePercent: c.BILLING_SERVICE_FEE_PERCENT,
      orderFeePercent: c.BILLING_ORDER_FEE_PERCENT,
      trialDays: c.BILLING_TRIAL_DAYS,
      graceDays: c.BILLING_GRACE_DAYS,
      pairingFee: c.BILLING_PAIRING_FEE,
      // Charging drivers needs in-app payments; with manual payments only partners are billed.
      customerServiceFee: c.PAYMENTS_DRIVER === 'manual' ? 0 : c.BILLING_CUSTOMER_SERVICE_FEE,
    },
    payments: {
      driver: c.PAYMENTS_DRIVER,
      merchantCode: c.PAYMENTS_MERCHANT_CODE ?? null,
      /** Whether drivers can pay in the app. With manual payments they pay partners in cash. */
      inApp: c.PAYMENTS_DRIVER !== 'manual',
      sandboxDelayMs: c.PAYMENTS_SANDBOX_DELAY_MS,
      timeoutMinutes: c.PAYMENTS_TIMEOUT_MINUTES,
      momo: {
        baseUrl: c.MOMO_BASE_URL.replace(/\/$/, ''),
        targetEnvironment: c.MOMO_TARGET_ENVIRONMENT,
        subscriptionKey: c.MOMO_SUBSCRIPTION_KEY ?? '',
        apiUser: c.MOMO_API_USER ?? '',
        apiKey: c.MOMO_API_KEY ?? '',
        currency: c.MOMO_CURRENCY ?? c.BILLING_CURRENCY,
        callbackUrl: c.MOMO_CALLBACKS ? `${c.PUBLIC_URL.replace(/\/$/, '')}/v1/payments/callbacks/mtn` : null,
      },
    },
  };
}
