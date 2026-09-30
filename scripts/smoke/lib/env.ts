/**
 * Environment + database for the smoke suite. MUST NOT import any app module: `src/server/config.ts` and
 * `src/server/db` read process.env when they are first imported, so everything here runs before them.
 *
 *   SMOKE_DB=empty (default)  fresh SQLite file in os.tmpdir(); migrations apply on first use
 *   SMOKE_DB=copy             online-backup snapshot of data/proctormind.db (safe while the dev server has it
 *                             open in WAL mode — never a raw file copy), migrated on first use
 *   SMOKE_KEEP=1              keep the temp directory (its path is printed) for inspection
 *   SMOKE_RUNNER=docker|auto  code runner mode for the suite (default "local": python3/node on this machine;
 *                             runner-backed tests skip themselves when the runner is unavailable)
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";

export interface SmokeEnv {
  root: string;
  dir: string;
  dbPath: string;
  dbSource: "empty" | "copy";
  keep: boolean;
}

/** Repository root (this file lives at scripts/smoke/lib). */
export const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");

const g = globalThis as typeof globalThis & { __smokeEnv?: SmokeEnv };

export function smokeEnv(): SmokeEnv {
  if (!g.__smokeEnv) throw new Error("prepareEnv() has not run — start the suite through scripts/smoke/run.ts");
  return g.__smokeEnv;
}

/** Set every env var the app reads, then create / snapshot the database. Idempotent. */
export async function prepareEnv(): Promise<SmokeEnv> {
  if (g.__smokeEnv) return g.__smokeEnv;
  process.chdir(REPO_ROOT); // migrations ("drizzle/") and bank solutions resolve against the cwd

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pm-smoke-"));
  const dbPath = path.join(dir, "smoke.db");
  const dbSource = process.env.SMOKE_DB === "copy" ? "copy" : "empty";

  // offline + deterministic: no model, no cloud voice, never a key that could be used by accident
  process.env.DATABASE_PATH = dbPath;
  process.env.LLM_DISABLED = "1";
  process.env.DEEPGRAM_DISABLED = "1";
  delete process.env.OPENAI_API_KEY;
  delete process.env.DEEPGRAM_API_KEY;
  // RUNNER_RUNTIME makes the runner require Docker even in local mode; the suite never wants that
  delete process.env.RUNNER_RUNTIME;
  process.env.RUNNER_MODE = process.env.SMOKE_RUNNER ?? "local";
  delete process.env.ADMIN_EMAILS;
  delete process.env.ADMIN_USER_IDS;
  if (process.env.NODE_ENV === "production") (process.env as Record<string, string>).NODE_ENV = "test";

  if (dbSource === "copy") {
    const src = path.join(REPO_ROOT, "data", "proctormind.db");
    if (!fs.existsSync(src)) throw new Error(`SMOKE_DB=copy but ${src} does not exist`);
    const live = new Database(src, { readonly: true, fileMustExist: true });
    try {
      await live.backup(dbPath);
    } finally {
      live.close();
    }
  }

  g.__smokeEnv = { root: REPO_ROOT, dir, dbPath, dbSource, keep: process.env.SMOKE_KEEP === "1" };
  return g.__smokeEnv;
}

/** Remove the temp directory (unless SMOKE_KEEP=1). */
export function cleanupEnv(): void {
  const env = g.__smokeEnv;
  if (!env || env.keep) return;
  try {
    fs.rmSync(env.dir, { recursive: true, force: true });
  } catch {
    /* best effort */
  }
}
