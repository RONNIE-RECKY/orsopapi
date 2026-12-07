import { inArray } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import type { Database } from '../db/client';
import { pushTokens } from '../db/schema';

export interface PushMessage {
  title: string;
  body: string;
  data?: Record<string, unknown>;
  /** Android channel; the provider app registers a high-importance "jobs" channel. */
  channelId?: string;
}

export interface PushNotifier {
  notifyUsers(userIds: string[], message: PushMessage): Promise<void>;
}

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

export class ExpoPushNotifier implements PushNotifier {
  constructor(
    private readonly db: Database,
    private readonly log: FastifyBaseLogger,
    private readonly accessToken?: string,
  ) {}

  async notifyUsers(userIds: string[], message: PushMessage) {
    if (userIds.length === 0) return;
    const rows = await this.db
      .select({ token: pushTokens.token })
      .from(pushTokens)
      .where(inArray(pushTokens.userId, userIds));
    if (rows.length === 0) return;

    const payload = rows.map((r) => ({
      to: r.token,
      title: message.title,
      body: message.body,
      data: message.data,
      sound: 'default',
      priority: 'high',
      channelId: message.channelId,
    }));

    try {
      const res = await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          ...(this.accessToken ? { Authorization: `Bearer ${this.accessToken}` } : {}),
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) this.log.warn({ status: res.status }, 'expo push rejected');
    } catch (err) {
      // Push is best-effort; sockets and polling cover the same events.
      this.log.warn({ err }, 'expo push failed');
    }
  }
}

export class NoopPushNotifier implements PushNotifier {
  readonly sent: { userIds: string[]; message: PushMessage }[] = [];

  async notifyUsers(userIds: string[], message: PushMessage) {
    this.sent.push({ userIds, message });
  }
}
