// Shared by the command-line scripts: reads .env.local and configures TLS the same way the app does.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import pg from "pg";

try { process.loadEnvFile(".env.local"); } catch { /* the variables can also come from the shell or CI */ }

export function need(...names) {
  const missing = names.filter((n) => !process.env[n]);
  if (missing.length) { console.error(`Set ${missing.join(", ")} (in .env.local or the environment).`); process.exit(1); }
}

/** The connection used for migrations and backups: DIRECT_URL, else DATABASE_URL. */
export function database() {
  const raw = process.env.DIRECT_URL || process.env.DATABASE_URL;
  if (!raw) { console.error("Set DIRECT_URL (or DATABASE_URL) first."); process.exit(1); }
  const url = new URL(raw);
  url.searchParams.delete("sslmode");
  const local = ["localhost", "127.0.0.1"].includes(url.hostname);
  if (!local && !process.env.DATABASE_CA) { console.error("Set DATABASE_CA to the certificate from Supabase (Database settings > SSL configuration)."); process.exit(1); }
  return { url, local };
}

export async function connect() {
  const { url, local } = database();
  const client = new pg.Client({ connectionString: url.toString(), ssl: local ? false : { ca: process.env.DATABASE_CA, rejectUnauthorized: true } });
  await client.connect();
  return client;
}

/** Runs pg_dump or pg_restore. The password goes through the environment, not the command line. */
export function pgTool(tool, args) {
  const { url, local } = database();
  const env = { ...process.env, PGHOST: url.hostname, PGPORT: url.port || "5432", PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password), PGDATABASE: url.pathname.slice(1) || "postgres" };
  if (!local) {
    const file = join(mkdtempSync(join(tmpdir(), "ims-")), "ca.crt");
    writeFileSync(file, process.env.DATABASE_CA);
    Object.assign(env, { PGSSLMODE: "verify-full", PGSSLROOTCERT: file });
  }
  if (tool === "pg_restore") args = ["--dbname", env.PGDATABASE, ...args];
  execFileSync(tool, args, { env, stdio: ["ignore", "inherit", "inherit"] });
}
