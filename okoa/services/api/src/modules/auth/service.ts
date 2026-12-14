import { randomUUID } from 'node:crypto';
import { normalizePhone, type AuthTokens, type DeviceSessionDTO, type SessionDTO } from '@okoa/shared';
import { and, desc, eq, gt, inArray, isNull, min, ne } from 'drizzle-orm';
import type { AppContext } from '../../context';
import { otpCodes, sessions, staff, users } from '../../db/schema';
import { AppError, badRequest, forbidden, notFound, tooMany, unauthorized } from '../../lib/errors';
import { generateOtp, hmac, randomToken, safeEqual, sha256 } from '../../lib/crypto';
import { deviceLabel, type ClientInfo } from '../../lib/device';
import type { Subject, TokenPayload } from '../../plugins/auth';
import { toUserDTO } from '../me/mappers';

const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_RESEND_MS = 30 * 1000;
const OTP_MAX_PER_HOUR = 5;
const OTP_MAX_ATTEMPTS = 5;

/** How long a live sign-in is trusted before the database is asked again. */
const ACTIVE_CACHE_MS = 15_000;
const ACTIVE_CACHE_MAX = 50_000;

export type SignAccessToken = (payload: TokenPayload) => string;

export interface IssuedTokens extends AuthTokens {
  sid: string;
}

export class AuthService {
  private readonly activeUntil = new Map<string, number>();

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

  async verifyOtp(rawPhone: string, code: string, client: ClientInfo): Promise<SessionDTO> {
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

    const { accessToken, refreshToken, expiresIn } = await this.issue({ sub: user.id, kind: 'user' }, client);
    return {
      accessToken,
      refreshToken,
      expiresIn,
      user: toUserDTO(user),
      isNewUser: inserted.length > 0 || !user.fullName,
    };
  }

  /** Starts a sign-in, or continues one when `familyId` is given (token rotation). */
  async issue(subject: Subject, client: ClientInfo, familyId: string = randomUUID()): Promise<IssuedTokens> {
    const { config } = this.ctx;
    const refreshToken = randomToken(48);
    const days = subject.kind === 'staff' ? config.consoleSessionDays : config.refreshTokenTtlDays;
    await this.ctx.db.insert(sessions).values({
      familyId,
      subjectKind: subject.kind,
      subjectId: subject.sub,
      tokenHash: sha256(refreshToken),
      userAgent: client.userAgent?.slice(0, 200),
      device: deviceLabel(client),
      expiresAt: new Date(Date.now() + days * 86_400_000),
    });
    return {
      sid: familyId,
      accessToken: this.signAccess({ ...subject, sid: familyId }),
      refreshToken,
      expiresIn: config.accessTokenTtl,
    };
  }

  private async currentSubject(kind: 'user' | 'staff', id: string): Promise<Subject | null> {
    const { db } = this.ctx;
    if (kind === 'user') {
      const user = await db.query.users.findFirst({ where: eq(users.id, id) });
      return user && !user.blockedAt && !user.deletedAt ? { sub: id, kind: 'user' } : null;
    }
    const member = await db.query.staff.findFirst({ where: eq(staff.id, id) });
    return member && !member.disabledAt ? { sub: id, kind: 'staff', role: member.role } : null;
  }

  /**
   * Rotates a refresh token. Presenting a token that was already rotated means it
   * leaked, so the whole sign-in it belongs to is ended.
   */
  async refresh(
    refreshToken: string,
    kind: 'user' | 'staff',
    client: ClientInfo,
  ): Promise<IssuedTokens & { subject: Subject }> {
    const { db } = this.ctx;
    const session = await db.query.sessions.findFirst({ where: eq(sessions.tokenHash, sha256(refreshToken)) });
    if (!session || session.subjectKind !== kind) throw unauthorized();

    if (session.revokedAt) {
      await this.endFamilies([session.familyId]);
      this.ctx.log.warn({ sid: session.familyId }, 'refresh token replayed, sign-in ended');
      throw unauthorized();
    }
    if (session.expiresAt < new Date()) throw unauthorized();

    const subject = await this.currentSubject(session.subjectKind, session.subjectId);
    if (!subject) {
      await this.endFamilies([session.familyId]);
      throw unauthorized();
    }

    const issued = await this.issue(
      subject,
      { ...client, device: client.device ?? session.device ?? undefined },
      session.familyId,
    );
    const next = await db.query.sessions.findFirst({
      where: eq(sessions.tokenHash, sha256(issued.refreshToken)),
      columns: { id: true },
    });
    await db.update(sessions).set({ revokedAt: new Date(), replacedBy: next?.id }).where(eq(sessions.id, session.id));
    return { ...issued, subject };
  }

  async logout(refreshToken: string) {
    const session = await this.ctx.db.query.sessions.findFirst({
      where: eq(sessions.tokenHash, sha256(refreshToken)),
      columns: { familyId: true },
    });
    if (session) await this.endFamilies([session.familyId]);
  }

  /** Whether a sign-in is still live. Answers from memory for a few seconds at a time. */
  async isActive(sid: string): Promise<boolean> {
    const cached = this.activeUntil.get(sid);
    if (cached && cached > Date.now()) return true;

    const [row] = await this.ctx.db
      .select({ id: sessions.id })
      .from(sessions)
      .where(and(eq(sessions.familyId, sid), isNull(sessions.revokedAt), gt(sessions.expiresAt, new Date())))
      .limit(1);
    if (!row) {
      this.activeUntil.delete(sid);
      return false;
    }
    if (this.activeUntil.size >= ACTIVE_CACHE_MAX) this.activeUntil.clear();
    this.activeUntil.set(sid, Date.now() + ACTIVE_CACHE_MS);
    return true;
  }

  async listDevices(subject: Subject, currentSid: string): Promise<DeviceSessionDTO[]> {
    const { db } = this.ctx;
    const live = await db
      .select()
      .from(sessions)
      .where(
        and(
          eq(sessions.subjectId, subject.sub),
          eq(sessions.subjectKind, subject.kind),
          isNull(sessions.revokedAt),
          gt(sessions.expiresAt, new Date()),
        ),
      )
      .orderBy(desc(sessions.createdAt));
    if (live.length === 0) return [];

    const firsts = await db
      .select({ familyId: sessions.familyId, at: min(sessions.createdAt) })
      .from(sessions)
      .where(
        inArray(
          sessions.familyId,
          live.map((s) => s.familyId),
        ),
      )
      .groupBy(sessions.familyId);
    const signedIn = new Map(firsts.map((f) => [f.familyId, f.at]));

    return live
      .map((s) => ({
        id: s.familyId,
        device: s.device ?? deviceLabel({ userAgent: s.userAgent ?? undefined }),
        signedInAt: (signedIn.get(s.familyId) ?? s.createdAt).toISOString(),
        lastActiveAt: s.createdAt.toISOString(),
        current: s.familyId === currentSid,
      }))
      .sort((a, b) => Number(b.current) - Number(a.current));
  }

  async signOutDevice(subject: Subject, sid: string) {
    const ended = await this.ctx.db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(sessions.familyId, sid), eq(sessions.subjectId, subject.sub), isNull(sessions.revokedAt)))
      .returning({ familyId: sessions.familyId });
    if (ended.length === 0) throw notFound('Signed-in device');
    this.forget([sid]);
  }

  /** Signs every device out except `keepSid`, or every device at all when it is omitted. */
  async signOutEverywhere(subjectId: string, keepSid?: string) {
    const ended = await this.ctx.db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(sessions.subjectId, subjectId),
          isNull(sessions.revokedAt),
          keepSid ? ne(sessions.familyId, keepSid) : undefined,
        ),
      )
      .returning({ familyId: sessions.familyId });
    const families = [...new Set(ended.map((e) => e.familyId))];
    this.forget(families);
    return families.length;
  }

  private async endFamilies(familyIds: string[]) {
    if (familyIds.length === 0) return;
    await this.ctx.db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(and(inArray(sessions.familyId, familyIds), isNull(sessions.revokedAt)));
    this.forget(familyIds);
  }

  private forget(familyIds: string[]) {
    for (const id of familyIds) {
      this.activeUntil.delete(id);
      this.ctx.realtime.endSession(id);
    }
  }
}
