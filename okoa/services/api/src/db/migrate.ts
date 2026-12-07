import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDatabase } from './client';

export async function runMigrations(databaseUrl: string) {
  const { db, pool } = createDatabase(databaseUrl);
  const here = path.dirname(fileURLToPath(import.meta.url));
  // Works from both src/db (tsx) and dist (bundled build).
  const candidates = [path.resolve(here, '../../drizzle'), path.resolve(here, '../drizzle')];
  const migrationsFolder = candidates.find((p) => existsSync(path.join(p, 'meta/_journal.json')));
  if (!migrationsFolder) throw new Error('Could not locate the drizzle migrations folder');
  try {
    await migrate(db, { migrationsFolder });
  } finally {
    await pool.end();
  }
}

const isEntrypoint = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);

if (isEntrypoint) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is not set');
    process.exit(1);
  }
  runMigrations(url)
    .then(() => console.log('Migrations applied'))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
