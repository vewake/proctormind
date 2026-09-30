import "server-only";
import path from "node:path";
import fs from "node:fs";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "./schema";

export const DATABASE_PATH = path.resolve(/*turbopackIgnore: true*/ process.env.DATABASE_PATH ?? "data/proctormind.db");

type DB = BetterSQLite3Database<typeof schema>;

const globalForDb = globalThis as unknown as { __pmDb?: DB };

function open(): DB {
  fs.mkdirSync(path.dirname(DATABASE_PATH), { recursive: true });
  const sqlite = new Database(DATABASE_PATH);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  const db = drizzle(sqlite, { schema });
  const migrationsFolder = path.resolve(/*turbopackIgnore: true*/ "drizzle");
  try {
    migrate(db, { migrationsFolder });
  } catch (err) {
    // Another process (e.g. a parallel build worker) applied the same migration first; re-check and move on.
    if (!(err instanceof Error && /already exists|duplicate column name/.test(String(err.cause ?? err.message)))) throw err;
    migrate(db, { migrationsFolder });
  }
  return db;
}

function getDb(): DB {
  return (globalForDb.__pmDb ??= open());
}

/**
 * Singleton drizzle client, opened (and migrated) lazily on first use — importing this module never
 * touches the database, so `next build` can load route modules in parallel workers safely.
 */
export const db: DB = new Proxy({} as DB, {
  get(_target, prop) {
    const real = getDb();
    const value = Reflect.get(real, prop, real);
    return typeof value === "function" ? value.bind(real) : value;
  },
});

export { schema };
