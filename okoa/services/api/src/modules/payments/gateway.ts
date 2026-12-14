import { randomUUID } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import type { Config } from '../../config';

export interface PaymentRequest {
  /** Our reference, sent to the gateway so statements can be matched. */
  reference: string;
  amount: number;
  currency: string;
  /** E.164, e.g. +2567XXXXXXXX. */
  phone: string;
  /** Shown to the payer on the approval prompt. */
  description: string;
}

export type GatewayOutcome = { status: 'pending' } | { status: 'successful' } | { status: 'failed'; reason: string };

export interface PendingPayment {
  externalRef: string;
  phone: string;
  createdAt: Date;
}

/**
 * A mobile money collection API. The payer gets an approval prompt on their
 * phone; we learn the outcome by asking the gateway (and, where it calls back,
 * by asking it again when it does).
 */
export interface PaymentGateway {
  readonly name: string;
  requestToPay(request: PaymentRequest): Promise<{ externalRef: string; outcome: GatewayOutcome }>;
  check(payment: PendingPayment): Promise<GatewayOutcome>;
}

export class GatewayUnavailableError extends Error {}

/* ---------- Sandbox ---------- */

/** Numbers ending in this are declined by the sandbox, to try the failure path. */
export const SANDBOX_DECLINED_SUFFIX = '000000';

/**
 * Moves no money. Approves every payment, after a delay if one is configured so
 * the apps can show the waiting state, except numbers ending in six zeros.
 */
export class SandboxGateway implements PaymentGateway {
  readonly name = 'sandbox';

  constructor(private readonly delayMs: number) {}

  private decide(phone: string, createdAt: Date): GatewayOutcome {
    if (Date.now() - createdAt.getTime() < this.delayMs) return { status: 'pending' };
    if (phone.endsWith(SANDBOX_DECLINED_SUFFIX)) {
      return { status: 'failed', reason: 'The payment was declined. Check your balance and try again.' };
    }
    return { status: 'successful' };
  }

  async requestToPay(request: PaymentRequest) {
    return { externalRef: `sbx_${randomUUID()}`, outcome: this.decide(request.phone, new Date()) };
  }

  async check(payment: PendingPayment) {
    return this.decide(payment.phone, payment.createdAt);
  }
}

/* ---------- MTN MoMo ---------- */

type Fetch = typeof fetch;

const MTN_REASONS: Record<string, string> = {
  APPROVAL_REJECTED: 'You declined the payment on your phone.',
  EXPIRED: 'The payment was not approved in time.',
  NOT_ENOUGH_FUNDS: 'There is not enough money on your mobile money account.',
  PAYER_LIMIT_REACHED: 'Your mobile money limit has been reached.',
  PAYER_NOT_FOUND: 'That number is not registered for MTN Mobile Money.',
  PAYEE_NOT_ALLOWED_TO_RECEIVE: 'The payment could not be received. Try again later.',
  TRANSACTION_CANCELED: 'The payment was cancelled.',
};

function mtnReason(reason: unknown): string {
  const code = typeof reason === 'string' ? reason : (reason as { code?: string } | null)?.code;
  return (code && MTN_REASONS[code]) ?? 'The payment did not go through. Try again.';
}

/**
 * MTN Mobile Money Collections ("request to pay"). Credentials come from the
 * MTN MoMo developer portal: a subscription key for the Collections product and
 * an API user and key for the target environment.
 */
export class MtnMomoGateway implements PaymentGateway {
  readonly name = 'mtn_momo';
  private token: { value: string; expiresAt: number } | null = null;

  constructor(
    private readonly config: Config['payments']['momo'],
    private readonly log: FastifyBaseLogger,
    private readonly fetchImpl: Fetch = fetch,
  ) {}

  private headers(extra: Record<string, string> = {}) {
    return {
      'Ocp-Apim-Subscription-Key': this.config.subscriptionKey,
      'X-Target-Environment': this.config.targetEnvironment,
      ...extra,
    };
  }

  private async call(path: string, init: RequestInit) {
    try {
      return await this.fetchImpl(`${this.config.baseUrl}${path}`, { ...init, signal: AbortSignal.timeout(15_000) });
    } catch (err) {
      this.log.warn({ err, path }, 'mtn momo request failed');
      throw new GatewayUnavailableError('MTN MoMo did not respond');
    }
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now()) return this.token.value;
    const basic = Buffer.from(`${this.config.apiUser}:${this.config.apiKey}`).toString('base64');
    const res = await this.call('/collection/token/', {
      method: 'POST',
      headers: { Authorization: `Basic ${basic}`, 'Ocp-Apim-Subscription-Key': this.config.subscriptionKey },
    });
    if (!res.ok) {
      this.log.error({ status: res.status }, 'mtn momo token request rejected');
      throw new GatewayUnavailableError('MTN MoMo rejected our credentials');
    }
    const body = (await res.json()) as { access_token: string; expires_in: number };
    this.token = { value: body.access_token, expiresAt: Date.now() + Math.max(60, body.expires_in - 60) * 1000 };
    return body.access_token;
  }

  async requestToPay(request: PaymentRequest) {
    const externalRef = randomUUID();
    const token = await this.accessToken();
    const res = await this.call('/collection/v1_0/requesttopay', {
      method: 'POST',
      headers: this.headers({
        Authorization: `Bearer ${token}`,
        'X-Reference-Id': externalRef,
        'Content-Type': 'application/json',
        ...(this.config.callbackUrl ? { 'X-Callback-Url': this.config.callbackUrl } : {}),
      }),
      body: JSON.stringify({
        amount: String(request.amount),
        currency: this.config.currency,
        externalId: request.reference,
        payer: { partyIdType: 'MSISDN', partyId: request.phone.replace(/^\+/, '') },
        payerMessage: request.description.slice(0, 160),
        payeeNote: request.reference,
      }),
    });

    if (res.status === 202) return { externalRef, outcome: { status: 'pending' } as const };
    if (res.status === 401) this.token = null;
    if (res.status >= 500 || res.status === 401) throw new GatewayUnavailableError(`MTN MoMo answered ${res.status}`);
    const body = (await res.json().catch(() => null)) as { code?: string; message?: string } | null;
    this.log.warn({ status: res.status, code: body?.code }, 'mtn momo refused a payment request');
    return { externalRef, outcome: { status: 'failed', reason: mtnReason(body?.code) } as const };
  }

  async check(payment: PendingPayment): Promise<GatewayOutcome> {
    const token = await this.accessToken();
    const res = await this.call(`/collection/v1_0/requesttopay/${encodeURIComponent(payment.externalRef)}`, {
      method: 'GET',
      headers: this.headers({ Authorization: `Bearer ${token}` }),
    });
    // A request can take a moment to become visible after it is accepted.
    if (res.status === 404) return { status: 'pending' };
    if (res.status === 401) this.token = null;
    if (!res.ok) throw new GatewayUnavailableError(`MTN MoMo answered ${res.status}`);
    const body = (await res.json()) as { status?: string; reason?: unknown };
    if (body.status === 'SUCCESSFUL') return { status: 'successful' };
    if (body.status === 'FAILED') return { status: 'failed', reason: mtnReason(body.reason) };
    return { status: 'pending' };
  }
}

export function createGateway(config: Config, log: FastifyBaseLogger): PaymentGateway {
  if (config.payments.driver === 'mtn_momo') return new MtnMomoGateway(config.payments.momo, log);
  return new SandboxGateway(config.payments.sandboxDelayMs);
}
