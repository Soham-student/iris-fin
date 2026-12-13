// Restores a backup into an EMPTY Supabase project. Usage: npm run restore <folder>
// Point DIRECT_URL and the Supabase keys at the NEW project first. Do not run migrations there beforehand.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { connect, need, pgTool } from "./env.mjs";

need("NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY");
const dir = process.argv[2];
if (!dir) { console.error("Usage: npm run restore <backup folder>"); process.exit(1); }
const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8"));

let db = await connect();
if ((await db.query("select 1 from pg_namespace where nspname='ims'")).rowCount) {
  console.error("The target database already has IMS data. Restore only into an empty project."); process.exit(1);
}
await db.end();

const once = ["--no-owner", "--single-transaction", "--exit-on-error"];
pgTool("pg_restore", [...once, "--data-only", join(dir, "auth.dump")]); // logins first: records refer to them
pgTool("pg_restore", [...once, join(dir, "ims.dump")]);
pgTool("pg_restore", [...once, join(dir, "migrations.dump")]);

db = await connect();
await db.query("insert into storage.buckets (id, name, public) values ('attachments','attachments',false) on conflict (id) do nothing");
const counts = (await db.query("select (select count(*) from ims.members)::int members, (select count(*) from ims.transactions)::int transactions, (select count(*) from ims.postings)::int postings")).rows[0];
await db.end();

const storage = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } }).storage.from("attachments");
let uploaded = 0;
for (const f of manifest.files) {
  const { error } = await storage.upload(f.path, await readFile(join(dir, "files", f.path)), { contentType: f.mime, upsert: true });
  if (error) console.error(`${f.path}: ${error.message}`);
  else uploaded++;
}
const same = Object.keys(manifest.counts).every((k) => manifest.counts[k] === counts[k]);
console.log(`Restored ${counts.members} members, ${counts.transactions} transactions, ${uploaded} of ${manifest.files.length} files.`);
if (!same || uploaded !== manifest.files.length) { console.error("The restored data does not match the backup manifest."); process.exit(1); }
console.log("Counts match the backup.");
