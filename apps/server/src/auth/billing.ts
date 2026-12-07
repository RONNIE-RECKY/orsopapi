import { createHmac, timingSafeEqual } from "node:crypto";
import type { Config } from "../config";
import type { PlanId } from "./plans";
import type { UserStore, User } from "./users";

/**
 * Stripe subscriptions over the REST API (no SDK needed). Checkout carries the plan
 * and user id in metadata; the webhook is the only place plans change.
 */
export class Billing {
  constructor(private readonly config: Config, private readonly users: UserStore, private readonly fetchImpl: typeof fetch = fetch) {}

  get enabled(): boolean {
    return Boolean(this.config.STRIPE_SECRET_KEY && this.config.STRIPE_WEBHOOK_SECRET);
  }

  private priceFor(plan: PlanId): string | undefined {
    return plan === "pro" ? this.config.STRIPE_PRICE_PRO : plan === "elite" ? this.config.STRIPE_PRICE_ELITE : undefined;
  }

  async checkoutUrl(user: User, plan: PlanId): Promise<string> {
    const price = this.priceFor(plan);
    if (!this.config.STRIPE_SECRET_KEY || !price) throw new Error(`billing not configured for ${plan}`);
    const form = new URLSearchParams({
      mode: "subscription",
      "line_items[0][price]": price,
      "line_items[0][quantity]": "1",
      success_url: `${this.config.APP_URL}/?billing=success`,
      cancel_url: `${this.config.APP_URL}/?billing=cancelled`,
      client_reference_id: user.id,
      "metadata[user_id]": user.id,
      "metadata[plan]": plan,
      "subscription_data[metadata][user_id]": user.id,
      "subscription_data[metadata][plan]": plan,
    });
    if (user.stripeCustomerId) form.set("customer", user.stripeCustomerId);
    else form.set("customer_email", user.email);
    const res = await this.fetchImpl("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: { authorization: `Bearer ${this.config.STRIPE_SECRET_KEY}`, "content-type": "application/x-www-form-urlencoded" },
      body: form,
    });
    const body = (await res.json()) as { url?: string; error?: { message: string } };
    if (!res.ok || !body.url) throw new Error(body.error?.message ?? `stripe ${res.status}`);
    return body.url;
  }

  /** Verify the Stripe-Signature header (HMAC-SHA256 over `${t}.${payload}`, 5 minute tolerance). */
  verify(payload: string, header: string | undefined, nowSec = Math.floor(Date.now() / 1000)): boolean {
    if (!header || !this.config.STRIPE_WEBHOOK_SECRET) return false;
    const parts = Object.fromEntries(header.split(",").map((kv) => kv.split("=") as [string, string]));
    const t = Number(parts.t);
    const sigs = header.split(",").filter((kv) => kv.startsWith("v1=")).map((kv) => kv.slice(3));
    if (!t || Math.abs(nowSec - t) > 300 || sigs.length === 0) return false;
    const expected = createHmac("sha256", this.config.STRIPE_WEBHOOK_SECRET).update(`${t}.${payload}`).digest();
    return sigs.some((s) => {
      const got = Buffer.from(s, "hex");
      return got.length === expected.length && timingSafeEqual(got, expected);
    });
  }

  /** Apply a verified webhook event. Returns a short description of what changed. */
  handle(event: { type: string; data: { object: Record<string, unknown> } }): string {
    const obj = event.data.object;
    const meta = (obj.metadata ?? {}) as Record<string, string>;
    switch (event.type) {
      case "checkout.session.completed": {
        const userId = meta.user_id ?? (obj.client_reference_id as string | undefined);
        const plan = meta.plan as PlanId | undefined;
        if (!userId || (plan !== "pro" && plan !== "elite")) return "ignored: missing metadata";
        this.users.setPlan(userId, plan, (obj.customer as string | undefined) ?? undefined);
        return `upgraded ${userId} to ${plan}`;
      }
      case "customer.subscription.updated": {
        const user = this.users.byStripeCustomer(obj.customer as string);
        if (!user) return "ignored: unknown customer";
        const status = obj.status as string;
        if (["canceled", "unpaid", "incomplete_expired"].includes(status)) {
          this.users.setPlan(user.id, "free");
          return `downgraded ${user.id} (${status})`;
        }
        const plan = meta.plan as PlanId | undefined;
        if (status === "active" && (plan === "pro" || plan === "elite")) this.users.setPlan(user.id, plan);
        return `updated ${user.id} (${status})`;
      }
      case "customer.subscription.deleted": {
        const user = this.users.byStripeCustomer(obj.customer as string);
        if (!user) return "ignored: unknown customer";
        this.users.setPlan(user.id, "free");
        return `downgraded ${user.id}`;
      }
      default:
        return `ignored ${event.type}`;
    }
  }
}
