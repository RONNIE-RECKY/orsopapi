import type { FastifyBaseLogger } from 'fastify';
import type { Config } from '../../config';

export interface SmsSender {
  send(to: string, message: string): Promise<void>;
}

class ConsoleSms implements SmsSender {
  constructor(private readonly log: FastifyBaseLogger) {}

  async send(to: string, message: string) {
    this.log.info({ to, message }, 'sms (console driver)');
  }
}

/** https://developers.africastalking.com/docs/sms/sending/bulk */
class AfricasTalkingSms implements SmsSender {
  private readonly endpoint: string;

  constructor(
    private readonly username: string,
    private readonly apiKey: string,
    private readonly senderId?: string,
  ) {
    this.endpoint =
      username === 'sandbox'
        ? 'https://api.sandbox.africastalking.com/version1/messaging'
        : 'https://api.africastalking.com/version1/messaging';
  }

  async send(to: string, message: string) {
    const body = new URLSearchParams({ username: this.username, to, message });
    if (this.senderId) body.set('from', this.senderId);

    const res = await fetch(this.endpoint, {
      method: 'POST',
      headers: {
        apiKey: this.apiKey,
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      throw new Error(`Africa's Talking responded ${res.status}: ${await res.text()}`);
    }
    const payload = (await res.json()) as {
      SMSMessageData?: { Recipients?: { status: string; statusCode: number }[] };
    };
    const recipient = payload.SMSMessageData?.Recipients?.[0];
    if (!recipient || recipient.statusCode >= 400) {
      throw new Error(`SMS to ${to} was not accepted: ${recipient?.status ?? 'no recipient in response'}`);
    }
  }
}

export function createSmsSender(config: Config, log: FastifyBaseLogger): SmsSender {
  if (config.sms.driver === 'africastalking') {
    return new AfricasTalkingSms(config.sms.username!, config.sms.apiKey!, config.sms.senderId);
  }
  return new ConsoleSms(log);
}
