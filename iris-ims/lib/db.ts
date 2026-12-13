import pg from "pg";

pg.types.setTypeParser(20, Number); // bigint paise (safe up to ~₹90 trillion)
pg.types.setTypeParser(1700, Number); // numeric
pg.types.setTypeParser(1082, (v) => v); // date stays "YYYY-MM-DD"

function makePool() {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("DATABASE_URL is not set");
  const url = new URL(raw);
  url.searchParams.delete("sslmode"); // TLS is configured below, with certificate verification
  const local = ["localhost", "127.0.0.1"].includes(url.hostname);
  return new pg.Pool({
    connectionString: url.toString(),
    max: Number(process.env.DB_POOL_MAX || 5),
    idleTimeoutMillis: 10_000,
    ssl: local ? false : { ca: process.env.DATABASE_CA || undefined, rejectUnauthorized: true },
  });
}
const globals = globalThis as unknown as { imsPool?: pg.Pool };
export const pool = () => (globals.imsPool ??= makePool());

export type Q = <T = any>(sql: string, params?: unknown[]) => Promise<T[]>;

/** Runs queries in one transaction as the signed-in user, so row level security applies.
 *  JIT compilation is off: these are short queries, and compiling them took longer than running them. */
export async function withUser<T>(uid: string, fn: (q: Q) => Promise<T>): Promise<T> {
  const client = await pool().connect();
  try {
    await client.query("begin");
    await client.query("select set_config('role','authenticated',true), set_config('request.jwt.claims',$1,true), set_config('jit','off',true)", [
      JSON.stringify({ sub: uid, role: "authenticated" }),
    ]);
    const result = await fn(async (sql, params) => (await client.query(sql, params as any[])).rows as any[]);
    await client.query("commit");
    return result;
  } catch (e) {
    await client.query("rollback").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
