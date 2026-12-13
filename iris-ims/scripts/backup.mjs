// Full backup: database (records and logins) plus every stored file. Usage: npm run backup [folder]
// The result holds payment proofs, contact details and password hashes. Keep it private and encrypted.
import { mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { connect, need, pgTool } from "./env.mjs";

need("NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY");
const dir = process.argv[2] || join("backups", new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-"));
await mkdir(join(dir, "files"), { recursive: true });

pgTool("pg_dump", ["--format=custom", "--schema=ims", `--file=${join(dir, "ims.dump")}`]);
pgTool("pg_dump", ["--format=custom", "--table=public.ims_migrations", `--file=${join(dir, "migrations.dump")}`]);
pgTool("pg_dump", ["--format=custom", "--data-only", "--table=auth.users", "--table=auth.identities", `--file=${join(dir, "auth.dump")}`]);

const db = await connect();
const docs = (await db.query("select path, thumb_path, mime, sha256 from ims.documents order by path")).rows;
const counts = (await db.query("select (select count(*) from ims.members)::int members, (select count(*) from ims.transactions)::int transactions, (select count(*) from ims.postings)::int postings")).rows[0];
await db.end();

const storage = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } }).storage.from("attachments");
const files = [], problems = [];
const wanted = docs.flatMap((d) => [{ path: d.path, mime: d.mime, sha256: d.sha256 }, ...(d.thumb_path ? [{ path: d.thumb_path, mime: "image/jpeg" }] : [])]);
for (const f of wanted) {
  const { data, error } = await storage.download(f.path);
  if (error || !data) { problems.push(`${f.path}: ${error?.message ?? "not found"}`); continue; }
  const bytes = Buffer.from(await data.arrayBuffer());
  if (f.sha256 && createHash("sha256").update(bytes).digest("hex") !== f.sha256) problems.push(`${f.path}: content differs from the recorded checksum`);
  const target = join(dir, "files", f.path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, bytes);
  files.push({ path: f.path, mime: f.mime });
}
await writeFile(join(dir, "manifest.json"), JSON.stringify({ created: new Date().toISOString(), counts, files, problems }, null, 2));
console.log(`Backup in ${dir}: ${counts.members} members, ${counts.transactions} transactions, ${files.length} of ${wanted.length} files.`);
if (problems.length) { console.error(`${problems.length} problem(s):\n${problems.join("\n")}`); process.exit(1); }
