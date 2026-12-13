// Applies supabase/migrations/*.sql in order, once each. Usage: npm run db:migrate (reads .env.local)
import { readdir, readFile } from "node:fs/promises";
import { connect } from "./env.mjs";

const db = await connect();
await db.query("create table if not exists public.ims_migrations (name text primary key, applied_at timestamptz default now())");
await db.query("alter table public.ims_migrations enable row level security");
const done = new Set((await db.query("select name from public.ims_migrations")).rows.map((r) => r.name));
for (const file of (await readdir("supabase/migrations")).filter((f) => f.endsWith(".sql")).sort()) {
  if (done.has(file)) continue;
  try {
    await db.query("begin");
    await db.query(await readFile(`supabase/migrations/${file}`, "utf8"));
    await db.query("insert into public.ims_migrations(name) values ($1)", [file]);
    await db.query("commit");
    console.log("applied", file);
  } catch (e) {
    await db.query("rollback");
    console.error(`failed in ${file}: ${e.message}${e.position ? " at position " + e.position : ""}`);
    process.exit(1);
  }
}
await db.end();
