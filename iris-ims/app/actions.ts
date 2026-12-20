"use server";
import { createHash, randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireSession, requireSessionNoMfa } from "@/lib/auth";
import { pool, withUser } from "@/lib/db";
import { friendly } from "@/lib/errors";
import { handlers, type Result } from "@/lib/handlers";
import { adminClient, userClient, BUCKET } from "@/lib/supabase";
import { appUrl } from "@/lib/url";
import {
  clearMfaVerifiedCookie,
  confirmMfaSetup,
  getMfaStatus,
  lookupAuthToken,
  markTokenUsed,
  resetMfa,
  setMfaVerifiedCookie,
  verifyMfaCode,
} from "@/lib/inhouse-auth";

export type State = {
  ok?: string;
  error?: string;
  secret?: string;
  created?: { purchase: string; payment: string };
};

async function allowed(key: string, max: number, seconds: number) {
  const { rows } = await pool().query(
    "select ims.hit_rate_limit($1,$2,$3) as ok",
    [key, max, seconds],
  );
  return rows[0].ok as boolean;
}

export async function act(_prev: State, form: FormData): Promise<State> {
  const session = await requireSession();
  const name = String(form.get("_action"));
  if (!Object.hasOwn(handlers, name)) return { error: "Unknown action." };
  let result: Result;
  try {
    if (!(await allowed(`write:${session.uid}`, 120, 60)))
      return { error: "Too many actions in a minute. Wait a little." };
    result = await handlers[name](form, session);
  } catch (e) {
    return { error: friendly(e) };
  }
  revalidatePath("/", "layout");
  if (result?.redirect) redirect(result.redirect);
  return {
    ok: result?.message ?? "Saved",
    secret: result?.secret,
    created: result?.created,
  };
}

export async function login(_prev: State, form: FormData): Promise<State> {
  const email = String(form.get("email") ?? "")
    .trim()
    .toLowerCase();
  const password = String(form.get("password") ?? "");
  try {
    const ip =
      (await headers()).get("x-forwarded-for")?.split(",")[0].trim() || "local";
    if (
      !(await allowed(`login:${email}`, 10, 600)) ||
      !(await allowed(`login-ip:${ip}`, 50, 600))
    )
      return {
        error: "Too many sign-in attempts. Try again in a few minutes.",
      };
    const { data, error } = await (
      await userClient()
    ).auth.signInWithPassword({ email, password });
    if (error) return { error: "Wrong email or password." };
    await clearMfaVerifiedCookie();
    if (data.user)
      await withUser(data.user.id, (q) =>
        q("select ims.log_auth_event($1)", ["sign_in"]),
      );
  } catch (e) {
    return { error: friendly(e) };
  }
  redirect("/");
}

export async function completeSetup(_prev: State, form: FormData): Promise<State> {
  const token = String(form.get("token") ?? "").trim();
  const pw = String(form.get("password") ?? "");
  const confirm = String(form.get("confirm") ?? "");
  if (pw.length < 10) return { error: "Use at least 10 characters." };
  if (pw !== confirm) return { error: "The two passwords do not match." };
  try {
    const ip = (await headers()).get("x-forwarded-for")?.split(",")[0].trim() || "local";
    if (!(await allowed(`setup-ip:${ip}`, 30, 600)))
      return { error: "Too many attempts. Try again in a few minutes." };
    const row = await lookupAuthToken(token);
    if (!row) return { error: "This link has expired or was already used. Ask an administrator for a new link." };
    if (!row.auth_user_id) {
      if (!row.email) return { error: "No email address is set on this member record." };
      const admin = adminClient();
      const { data, error } = await admin.auth.admin.createUser({
        email: row.email,
        password: pw,
        email_confirm: true,
      });
      if (error || !data.user) return { error: error?.message ?? "Could not create login." };
      await pool().query("update ims.members set auth_user_id=$1 where id=$2", [data.user.id, row.member_id]);
    } else {
      const { error } = await adminClient().auth.admin.updateUserById(row.auth_user_id, {
        password: pw,
        email_confirm: true,
      });
      if (error) return { error: error.message };
    }
    await markTokenUsed(row.id);
  } catch (e) {
    return { error: friendly(e) };
  }
  redirect("/login?notice=password_set");
}

export async function verifyMfa(_prev: State, form: FormData): Promise<State> {
  const session = await requireSessionNoMfa();
  const code = String(form.get("code") ?? "").trim();
  if (!code) return { error: "Enter the 6-digit code from your authenticator app." };
  try {
    if (!(await allowed(`mfa:${session.uid}`, 10, 300)))
      return { error: "Too many attempts. Wait a few minutes and try again." };
    const res = await verifyMfaCode(session.me.id, code);
    if (!res.ok) return { error: "Invalid code. Check your authenticator app and try again." };
    await setMfaVerifiedCookie(session.uid);
  } catch (e) {
    return { error: friendly(e) };
  }
  redirect("/");
}

export async function confirmMfaAction(_prev: State, form: FormData): Promise<State> {
  const session = await requireSessionNoMfa();
  const code = String(form.get("code") ?? "").trim();
  if (!code) return { error: "Enter the 6-digit code from your authenticator app." };
  try {
    if (!(await allowed(`mfa-setup:${session.uid}`, 10, 300)))
      return { error: "Too many attempts. Wait a few minutes and try again." };
    const recovery = await confirmMfaSetup(session.me.id, code);
    if (!recovery) return { error: "That code did not match. Check the time on your phone and try again." };
    await setMfaVerifiedCookie(session.uid);
    revalidatePath("/", "layout");
    return {
      ok: "Authenticator app enabled.",
      secret: recovery.join("\n"),
    };
  } catch (e) {
    return { error: friendly(e) };
  }
}

export async function disableMfaAction(): Promise<State> {
  const session = await requireSession();
  try {
    const status = await getMfaStatus(session.me.id);
    if (status.required) return { error: "Your club requires two-factor authentication, so it cannot be turned off." };
    await resetMfa(session.me.id);
    await clearMfaVerifiedCookie();
    revalidatePath("/", "layout");
    return { ok: "Authenticator app turned off." };
  } catch (e) {
    return { error: friendly(e) };
  }
}

export async function requestReset(_prev: State, form: FormData): Promise<State> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const same = { ok: "If that email has a login, a link to set a new password is on its way. Check your inbox." };
  if (!email) return { error: "Enter your email address." };
  try {
    const ip = (await headers()).get("x-forwarded-for")?.split(",")[0].trim() || "local";
    if (!(await allowed(`reset:${email}`, 3, 600)) || !(await allowed(`reset-ip:${ip}`, 20, 600)))
      return { error: "Too many requests. Try again in a few minutes." };
    await (await userClient()).auth.resetPasswordForEmail(email, { redirectTo: `${appUrl()}/auth/confirm` });
  } catch (e) {
    console.error("reset email failed", e);   // never tell the visitor whether the address exists
  }
  return same;
}

export async function googleLogin() {
  const { data, error } = await (await userClient()).auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${appUrl()}/auth/callback` },
  });
  if (error || !data.url) redirect("/login?error=google_failed");
  redirect(data.url);
}

/* ---------- uploads: the browser sends the file straight to private storage with a one-time link ---------- */
const TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "application/pdf": "pdf",
  "text/csv": "csv",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
};

function sniff(b: Buffer): string | null {
  if (
    b
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (
    b.toString("ascii", 0, 4) === "RIFF" &&
    b.toString("ascii", 8, 12) === "WEBP"
  )
    return "image/webp";
  if (b.toString("ascii", 0, 5) === "%PDF-") return "application/pdf";
  if (b.toString("ascii", 0, 4) === "PK\x03\x04")
    return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  return b.subarray(0, 4096).includes(0) ? null : "text/csv";
}

const maxBytes = async (uid: string) =>
  (await withUser(uid, (q) => q("select max_file_mb from ims.settings")))[0]
    .max_file_mb * 1048576;

type Signed =
  | { error: string }
  | {
      error?: undefined;
      token: string;
      path: string;
      thumbToken: string | null;
      thumbPath: string | null;
    };

export async function signUpload(input: {
  entity: string;
  entityId: string;
  category: string;
  type: string;
  size: number;
  thumb: boolean;
}): Promise<Signed> {
  const session = await requireSession();
  try {
    if (!(await allowed(`upload:${session.uid}`, 60, 60)))
      return { error: "Too many uploads in a minute." };
    const ext = TYPES[input.type];
    if (!ext)
      return {
        error: "Only PNG, JPG, WEBP, PDF, CSV and XLSX files are allowed.",
      };
    if (!(input.size > 0) || input.size > (await maxBytes(session.uid)))
      return { error: "This file is larger than the allowed size." };
    const [{ ok }] = await withUser(session.uid, (q) =>
      q("select ims.can_attach($1,$2) as ok", [input.entity, input.entityId]),
    );
    if (!ok) return { error: "You cannot attach files to this record." };
    const storage = adminClient().storage.from(BUCKET);
    const path = `${session.uid}/${randomUUID()}.${ext}`;
    const main = await storage.createSignedUploadUrl(path);
    if (main.error) return { error: `Storage: ${main.error.message}` };
    let thumbPath: string | null = null,
      thumbToken: string | null = null;
    if (input.thumb) {
      thumbPath = `${session.uid}/${randomUUID()}-thumb.jpg`;
      thumbToken =
        (await storage.createSignedUploadUrl(thumbPath)).data?.token ?? null;
    }
    return { token: main.data.token, path, thumbToken, thumbPath };
  } catch (e) {
    return { error: friendly(e) };
  }
}

export async function finalizeUpload(input: {
  entity: string;
  entityId: string;
  category: string;
  name: string;
  path: string;
  thumbPath: string | null;
}): Promise<State> {
  const session = await requireSession();
  const mine = (p: string) =>
    p.startsWith(`${session.uid}/`) && /^[\w-]+\/[\w.-]+$/.test(p);
  if (!mine(input.path) || (input.thumbPath && !mine(input.thumbPath)))
    return { error: "Invalid upload." };
  const storage = adminClient().storage.from(BUCKET);
  const objects = [input.path, ...(input.thumbPath ? [input.thumbPath] : [])];
  try {
    const used = await pool().query(
      "select 1 from ims.documents where path = any($1) or thumb_path = any($1)",
      [objects],
    );
    if (used.rowCount) return { ok: "Already saved" };
    const { data, error } = await storage.download(input.path);
    if (error || !data) return { error: "The file did not arrive. Try again." };
    const bytes = Buffer.from(await data.arrayBuffer());
    const mime = sniff(bytes);
    if (
      !mime ||
      !input.path.endsWith(`.${TYPES[mime]}`) ||
      bytes.length > (await maxBytes(session.uid))
    ) {
      await storage.remove(objects);
      return {
        error: "The file content does not match an allowed type or size.",
      };
    }
    let thumbPath = input.thumbPath;
    if (thumbPath) {
      const t = await storage.download(thumbPath);
      const tb = t.data ? Buffer.from(await t.data.arrayBuffer()) : null;
      if (!tb || tb.length > 200_000 || sniff(tb) !== "image/jpeg") {
        await storage.remove([thumbPath]);
        thumbPath = null;
      }
    }
    const [{ r }] = await withUser(session.uid, (q) =>
      q("select ims.add_document($1) as r", [
        JSON.stringify({
          entity: input.entity,
          entity_id: input.entityId,
          category: input.category,
          path: input.path,
          thumb_path: thumbPath,
          file_name:
            input.name.replace(/[^\p{L}\p{N} ._()-]/gu, "_").slice(-120) ||
            "file",
          mime,
          size_bytes: bytes.length,
          sha256: createHash("sha256").update(bytes).digest("hex"),
        }),
      ]),
    );
    if (!r.created && r.path !== input.path) await storage.remove(objects); // identical file already stored once
    revalidatePath("/", "layout");
    return { ok: "Attached" };
  } catch (e) {
    await storage.remove(objects);
    return { error: friendly(e) };
  }
}
