import { buildApp } from './app';
import { loadConfig } from './config';
import { runMigrations } from './db/migrate';
import { attachSocketServer } from './realtime/socket';

const config = loadConfig();

if (process.env.MIGRATE_ON_BOOT === 'true') {
  await runMigrations(config.databaseUrl);
}

const app = await buildApp({ config });
attachSocketServer(app);
app.services.requests.dispatcher.start();
app.services.billing.start();
app.services.orders.start();
app.services.payments.start();

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'shutting down');
  await app.close();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

await app.listen({ port: config.port, host: config.host });
