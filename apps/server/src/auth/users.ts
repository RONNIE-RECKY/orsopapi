import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { Db } from "../db";
import { planFor, type Plan, type PlanId } from "./plans";

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
const SESSION_DAYS = 30;

export interface User {
  id: string;
  email: string;
  name: string;
  plan: PlanId;
  stripeCustomerId: string | null;
  createdAt: number;
}

interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  plan: string;
  stripe_customer_id: string | null;
  created_at: number;
}

const toUser = (r: UserRow): User => ({
  id: r.id,
  email: r.email,
  name: r.name,
  plan: planFor(r.plan).id,
  stripeCustomerId: r.stripe_customer_id,
  createdAt: r.created_at,
});

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, 64);
  return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, saltB64, keyB64] = stored.split("$");
  if (algo !== "scrypt" || !saltB64 || !keyB64) return false;
  const expected = Buffer.from(keyB64, "base64");
  const key = await scryptAsync(password, Buffer.from(saltB64, "base64"), expected.length);
  return timingSafeEqual(key, expected);
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export class AuthError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export class UserStore {
  constructor(private readonly db: Db, private readonly now: () => number = Date.now) {}

  async register(email: string, password: string, name: string): Promise<User> {
    const normalized = email.trim().toLowerCase();
    if (this.db.prepare("SELECT 1 FROM users WHERE email = ?").get(normalized)) {
      throw new AuthError("An account with this email already exists.", 409);
    }
    const id = randomUUID();
    this.db
      .prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(id, normalized, name.trim(), await hashPassword(password), this.now());
    return this.byId(id)!;
  }

  async login(email: string, password: string): Promise<User> {
    const row = this.db.prepare("SELECT * FROM users WHERE email = ?").get(email.trim().toLowerCase()) as UserRow | undefined;
    // Hash anyway on unknown emails so response time doesn't reveal which accounts exist.
    const ok = row ? await verifyPassword(password, row.password_hash) : (await hashPassword(password), false);
    if (!row || !ok) throw new AuthError("Wrong email or password.", 401);
    return toUser(row);
  }

  createSession(userId: string): string {
    const token = randomBytes(32).toString("base64url");
    const now = this.now();
    this.db
      .prepare("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
      .run(sha256(token), userId, now, now + SESSION_DAYS * 86400_000);
    return token;
  }

  userForToken(token: string | undefined): User | undefined {
    if (!token) return undefined;
    const row = this.db
      .prepare("SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?")
      .get(sha256(token), this.now()) as UserRow | undefined;
    return row ? toUser(row) : undefined;
  }

  revokeSession(token: string): void {
    this.db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256(token));
  }

  byId(id: string): User | undefined {
    const row = this.db.prepare("SELECT * FROM users WHERE id = ?").get(id) as UserRow | undefined;
    return row ? toUser(row) : undefined;
  }

  byStripeCustomer(customerId: string): User | undefined {
    const row = this.db.prepare("SELECT * FROM users WHERE stripe_customer_id = ?").get(customerId) as UserRow | undefined;
    return row ? toUser(row) : undefined;
  }

  setPlan(userId: string, plan: PlanId, stripeCustomerId?: string): void {
    if (stripeCustomerId) {
      this.db.prepare("UPDATE users SET plan = ?, stripe_customer_id = ? WHERE id = ?").run(plan, stripeCustomerId, userId);
    } else {
      this.db.prepare("UPDATE users SET plan = ? WHERE id = ?").run(plan, userId);
    }
  }

  updateName(userId: string, name: string): void {
    this.db.prepare("UPDATE users SET name = ? WHERE id = ?").run(name.trim(), userId);
  }

  /** Count one Quant request against today's quota; returns false if the plan's limit is reached. */
  consumeQuant(user: User, plan: Plan): { ok: boolean; used: number; limit: number } {
    const day = new Date(this.now()).toISOString().slice(0, 10);
    const row = this.db.prepare("SELECT quant_requests FROM usage WHERE user_id = ? AND day = ?").get(user.id, day) as
      | { quant_requests: number }
      | undefined;
    const used = row?.quant_requests ?? 0;
    if (used >= plan.quantPerDay) return { ok: false, used, limit: plan.quantPerDay };
    this.db
      .prepare("INSERT INTO usage (user_id, day, quant_requests) VALUES (?, ?, 1) ON CONFLICT(user_id, day) DO UPDATE SET quant_requests = quant_requests + 1")
      .run(user.id, day);
    return { ok: true, used: used + 1, limit: plan.quantPerDay };
  }

  quantUsedToday(userId: string): number {
    const day = new Date(this.now()).toISOString().slice(0, 10);
    const row = this.db.prepare("SELECT quant_requests FROM usage WHERE user_id = ? AND day = ?").get(userId, day) as
      | { quant_requests: number }
      | undefined;
    return row?.quant_requests ?? 0;
  }
}
