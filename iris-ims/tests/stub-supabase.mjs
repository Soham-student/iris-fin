// TEST ONLY. A small stand-in for the parts of Supabase Auth and Storage that the app calls, so the app can be
// exercised without a Supabase project. It is NOT Supabase: verify sign-in and uploads again after deploying.
import { createServer } from "node:http";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import pg from "pg";

export const STUB = { port: 54321, anon: "test-anon-key", service: "test-service-key" };
const db = new pg.Pool({ connectionString: process.env.STUB_DB || "postgres://postgres:postgres@localhost:5432/ims_app" });
const files = new Map(), tokens = new Map(), sessions = new Map();

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const user = (r) => ({ id: r.id, email: r.email, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() });
function session(row) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const body = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: row.id, exp, role: "authenticated", jti: randomUUID() })}`;
  const access_token = `${body}.${createHmac("sha256", "test").update(body).digest("base64url")}`;
  const refresh_token = randomBytes(16).toString("hex");
  sessions.set(access_token, row.id);
  sessions.set(refresh_token, row.id);
  return { access_token, refresh_token, token_type: "bearer", expires_in: 3600, expires_at: exp, user: user(row) };
}
const byId = async (id) => (await db.query("select * from auth.users where id=$1", [id])).rows[0];

const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x"), path = url.pathname;
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks);
  const json = () => (raw.length ? JSON.parse(raw.toString()) : {});
  const send = (code, body, headers = {}) => {
    res.writeHead(code, { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*",
      "content-type": "application/json", ...headers });
    res.end(Buffer.isBuffer(body) ? body : JSON.stringify(body));
  };
  const bearer = (req.headers.authorization || "").replace(/^Bearer /, "");
  const isService = bearer === STUB.service;
  try {
    if (req.method === "OPTIONS") return send(204, {});
    if (path === "/auth/v1/token") {
      const body = json();
      const row = url.searchParams.get("grant_type") === "password"
        ? (await db.query("select * from auth.users where email=$1 and password=$2", [body.email, body.password])).rows[0]
        : await byId(sessions.get(body.refresh_token));
      return row ? send(200, session(row)) : send(400, { error: "invalid_grant", error_description: "Invalid login credentials", code: "invalid_credentials", msg: "Invalid login credentials" });
    }
    if (path === "/auth/v1/user") {
      const row = sessions.has(bearer) ? await byId(sessions.get(bearer)) : null;
      if (!row) return send(401, { msg: "invalid token" });
      if (req.method === "PUT") await db.query("update auth.users set password=$2 where id=$1", [row.id, json().password]);
      return send(200, user(row));
    }
    if (path === "/auth/v1/logout") { sessions.delete(bearer); return send(204, {}); }
    if (path === "/auth/v1/recover") {
      // no email is sent; tests read the one-time link from the log
      const { email } = json(); const r = (await db.query("select id from auth.users where email=$1", [email])).rows[0];
      if (r) console.log(`mail recovery ${email} token recovery-${r.id}`);
      return send(200, {});
    }
    if (path === "/auth/v1/verify") {
      // No email is sent here. The one-time token for an invited user is "invite-<user id>" and works once.
      const { token_hash = "" } = json();
      const row = /^(invite|recovery)-/.test(token_hash) ? await byId(token_hash.replace(/^\w+-/, "")) : null;
      if (!row || (token_hash.startsWith("invite-") && row.password !== null)) return send(403, { code: "otp_expired", msg: "Token has expired or is invalid" });
      return send(200, session(row));
    }
    if (path.startsWith("/auth/v1/admin/users") || path === "/auth/v1/invite") {
      if (!isService) return send(403, { msg: "service key required" });
      const id = path.split("/")[5];
      if (req.method === "GET") { const r = await byId(id); return r ? send(200, user(r)) : send(404, { msg: "not found" }); }
      if (req.method === "POST") {
        const { email, password } = json();
        const r = await db.query("insert into auth.users(email,password) values ($1,$2) on conflict (email) do nothing returning *", [email, password ?? null]);
        if (path === "/auth/v1/invite" && r.rows[0]) console.log(`mail invite ${email} token invite-${r.rows[0].id}`);
        return r.rows[0] ? send(200, user(r.rows[0])) : send(422, { msg: "A user with this email address has already been registered" });
      }
      if (req.method === "PUT") { await db.query("update auth.users set password=$2 where id=$1", [id, json().password]); return send(200, user(await byId(id))); }
      if (req.method === "DELETE") { await db.query("delete from auth.users where id=$1", [id]); return send(200, {}); }
    }

    const store = "/storage/v1/object/";
    if (path.startsWith(store)) {
      const rest = decodeURIComponent(path.slice(store.length));
      const sign = (key, seconds) => { const t = randomBytes(16).toString("hex"); tokens.set(t, { key, until: Date.now() + seconds * 1000 }); return t; };
      const valid = (key) => { const t = tokens.get(url.searchParams.get("token")); return t && t.key === key && t.until > Date.now(); };
      const readUpload = async () => {
        const type = req.headers["content-type"] || "application/octet-stream";
        if (!type.startsWith("multipart/")) return { bytes: raw, type };
        const form = await new Response(raw, { headers: { "content-type": type } }).formData();
        const blob = [...form.values()].find((v) => typeof v !== "string");
        return { bytes: Buffer.from(await blob.arrayBuffer()), type: blob.type };
      };
      if (rest.startsWith("upload/sign/")) {
        const key = rest.slice("upload/sign/".length);
        if (req.method === "POST") return isService ? send(200, { url: `/object/upload/sign/${key}?token=${sign(key, 7200)}` }) : send(403, { message: "denied" });
        if (!valid(key)) return send(403, { message: "invalid upload token" });
        files.set(key, await readUpload());
        return send(200, { Key: key });
      }
      if (rest.startsWith("sign/")) {
        const key = rest.slice("sign/".length);
        if (req.method === "POST") return isService && files.has(key) ? send(200, { signedURL: `/object/sign/${key}?token=${sign(key, json().expiresIn)}` }) : send(404, { message: "not found" });
        const f = files.get(key);
        if (!valid(key) || !f) return send(403, { message: "expired or invalid link" });
        const extra = url.searchParams.has("download") ? { "content-disposition": `attachment; filename="${encodeURIComponent(url.searchParams.get("download"))}"` } : {};
        return send(200, f.bytes, { "content-type": f.type, ...extra });
      }
      if (!isService) return send(403, { message: "denied" });
      if (req.method === "POST") { files.set(rest, await readUpload()); return send(200, { Key: rest }); }
      if (req.method === "DELETE") { for (const p of json().prefixes) files.delete(`${rest}/${p}`); return send(200, []); }
      const f = files.get(rest);
      return f ? send(200, f.bytes, { "content-type": f.type }) : send(404, { message: "not found" });
    }
    send(404, { message: "not implemented in stub" });
  } catch (e) {
    console.error(e);
    send(500, { message: e.message });
  }
});
server.listen(STUB.port, () => console.log(`stub Supabase (test only) on :${STUB.port}`));
