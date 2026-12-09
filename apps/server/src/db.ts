import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  plan TEXT NOT NULL DEFAULT 'free',
  stripe_customer_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS usage (
  user_id TEXT NOT NULL,
  day TEXT NOT NULL,
  quant_requests INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);
CREATE TABLE IF NOT EXISTS news_events (
  id TEXT PRIMARY KEY,
  time INTEGER NOT NULL,
  currency TEXT NOT NULL,
  title TEXT NOT NULL,
  impact TEXT NOT NULL,
  forecast REAL, previous REAL, actual REAL,
  forecast_text TEXT, previous_text TEXT, actual_text TEXT,
  released_at_ms INTEGER,
  release_context TEXT
);
CREATE INDEX IF NOT EXISTS news_time ON news_events(time);
CREATE TABLE IF NOT EXISTS news_reactions (
  event_id TEXT PRIMARY KEY,
  event_key TEXT NOT NULL,
  time INTEGER NOT NULL,
  z REAL NOT NULL,
  surprise REAL NOT NULL,
  move1m REAL NOT NULL, move5m REAL NOT NULL, move15m REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS reactions_key ON news_reactions(event_key);
`;

export type Db = DatabaseSync;

export function openDb(path: string): Db {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  db.exec(SCHEMA);
  // Columns added after the first release of the schema.
  const cols = new Set((db.prepare("PRAGMA table_info(news_events)").all() as { name: string }[]).map((c) => c.name));
  if (!cols.has("release_context")) db.exec("ALTER TABLE news_events ADD COLUMN release_context TEXT");
  return db;
}
