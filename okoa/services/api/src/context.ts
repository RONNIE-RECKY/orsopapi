import type { FastifyBaseLogger } from 'fastify';
import type { Config } from './config';
import type { Database } from './db/client';
import type { PushNotifier } from './lib/push';
import type { SmsSender } from './lib/sms';
import type { Storage } from './lib/storage';
import type { RealtimeHub } from './realtime/hub';

export interface AppContext {
  config: Config;
  db: Database;
  log: FastifyBaseLogger;
  storage: Storage;
  sms: SmsSender;
  push: PushNotifier;
  realtime: RealtimeHub;
}
