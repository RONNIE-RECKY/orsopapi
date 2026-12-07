import { normalizePhone, type AuthTokens, type SessionDTO } from '@okoa/shared';
import { and, desc, eq, gt, isNull } from 'drizzle-orm';
import type { AppContext } from '../../context';
import { otpCodes, sessions, users } from '../../db/schema';
import { AppError, badRequest, forbidden, tooMany, unauthorized } from '../../lib/errors';
import { generateOtp, hmac, randomToken, safeEqual, sha256 } from '../../lib/crypto';
import type { TokenPayload } from '../../plugins/auth';
import { toUserDTO } from '../me/mappers';

const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_RESEND_MS = 30 * 1000;
const OTP_MAX_PER_HOUR = 5;
const OTP_MAX_ATTEMPTS = 5;

export type SignAccessToken = (payload: TokenPayload) => string;

export class AuthService {
  constructor(
    private readonly ctx: AppContext,
    private readonly signAccess: SignAccessToken,
  ) {}

  private hashOtp(phone: string, code: string) {
    return hmac(this.ctx.config.otpPepper, `${phone}:${code}`);
  }

  private requirePhone(raw: string) {
    const phone = normalizePhone(raw);
    if (!phone) throw new AppError(422, 'invalid_phone', 'Enter a valid mobile number');
    return phone;
  }

  async requestOtp(rawPhone: string) {
    const phone = this.requirePhone(rawPhone);
    const { db, config, sms } = this.ctx;

    const recent = await db
      .select({ createdAt: otpCodes.createdAt })
      .from(otpCodes)
      .where(and(eq(otpCodes.phone, phone), gt(otpCodes.createdAt, new Date(Date.now() - 60 * 60 * 1000))))
      .orderBy(desc(otpCodes.createdAt));

    if (recent.length >= OTP_MAX_PER_HOUR) {
      throw tooMany('Too many codes requested. Try again in an hour.');
    }
    const last = recent[0];
    if (last && Date.now() - last.createdAt.getTime() < OTP_RESEND_MS) {
      throw tooMany('Please wait a few seconds before requesting another code.');
    }

    const code = generateOtp();
    await db.insert(otpCodes).values({
      phone,
      codeHash: this.hashOtp(phone, code),
      expiresAt: new Date(Date.now() + OTP_TTL_MS),
    });
    await sms.send(phone, `${code} is your Okoa verification code. It expires in 5 minutes. Never share it.`);

    const exposeCode = config.env === 'development' && config.sms.driver === 'console';
    return {
      phone,
      expiresIn: OTP_TTL_MS / 1000,
      retryAfter: OTP_RESEND_MS / 1000,
      ...(exposeCode ? { devCode: code } : {}),
    };
  }

  async verifyOtp(rawPhone: string, code: string, userAgent?: string): Promise<SessionDTO> {
    const phone = this.requirePhone(rawPhone);
    const { db } = this.ctx;

    const [otp] = await db
      .select()
      .from(otpCodes)
      .where(and(eq(otpCodes.phone, phone), isNull(otpCodes.consumedAt), gt(otpCodes.expiresAt, new Date())))
      .orderBy(desc(otpCodes.createdAt))
      .limit(1);

    if (!otp) throw badRequest('This code has expired. Request a new one.');
    if (otp.attempts >= OTP_MAX_ATTEMPTS) throw tooMany('Too many wrong attempts. Request a new code.');

    if (!safeEqual(otp.codeHash, this.hashOtp(phone, code))) {
      await db
        .update(otpCodes)
        .set({ attempts: otp.attempts + 1 })
        .where(eq(otpCodes.id, otp.id));
      throw new AppError(400, 'invalid_code', 'That code is not correct');
    }

    await db.update(otpCodes).set({ consumedAt: new Date() }).where(eq(otpCodes.id, otp.id));

    const inserted = await db.insert(users).values({ phone }).onConflictDoNothing().returning();
    const user = inserted[0] ?? (await db.query.users.findFirst({ where: eq(users.phone, phone) }));
    if (!user) throw new Error(`User for ${phone} vanished after upsert`);
    if (user.blockedAt) throw forbidden('This account has been blocked. Contact support.');

    const tokens = await this.issue({ sub: user.id, kind: 'user' }, userAgent);
    return { ...tokens, user: toUserDTO(user), isNewUser: inserted.length > 0 || !user.fullName };
  }

  async issue(payload: TokenPayload, userAgent?: string): Promise<AuthTokens> {
    const refreshToken = randomToken(48);
    await this.ctx.db.insert(sessions).values({
      subjectKind: payload.kind,
      subjectId: payload.sub,
      tokenHash: sha256(refreshToken),
      userAgent: userAgent?.slice(0, 200),
      expiresAt: new Date(Date.now() + this.ctx.config.refreshTokenTtlDays * 86_400_000),
    });
    return {
      accessToken: this.signAccess(payload),
      refreshToken,
      expiresIn: this.ctx.config.accessTokenTtl,
    };
  }

  /**
   * Rotates a refresh token. Presenting a token that was already rotated means it
   * leaked, so every session for that subject is revoked.
   */
  async refresh(
    refreshToken: string,
    resolvePayload: (kind: 'user' | 'staff', subjectId: string) => Promise<TokenPayload | null>,
    userAgent?: string,
  ): Promise<AuthTokens> {
    const { db } = this.ctx;
    const session = await db.query.sessions.findFirst({ where: eq(sessions.tokenHash, sha256(refreshToken)) });
    if (!session) throw unauthorized();

    if (session.revokedAt) {
      await db
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(sessions.subjectId, session.subjectId), isNull(sessions.revokedAt)));
      throw unauthorized();
    }
    if (session.expiresAt < new Date()) throw unauthorized();

    const payload = await resolvePayload(session.subjectKind, session.subjectId);
    if (!payload) throw unauthorized();

    const tokens = await this.issue(payload, userAgent);
    const next = await db.query.sessions.findFirst({
      where: eq(sessions.tokenHash, sha256(tokens.refreshToken)),
      columns: { id: true },
    });
    await db
      .update(sessions)
      .set({ revokedAt: new Date(), replacedBy: next?.id })
      .where(eq(sessions.id, session.id));
    return tokens;
  }

  async logout(refreshToken: string) {
    await this.ctx.db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(sessions.tokenHash, sha256(refreshToken)), isNull(sessions.revokedAt)));
  }
}
