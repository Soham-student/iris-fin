import { cookies } from "next/headers";
import { pool } from "./db";
import { appUrl } from "./url";
import {
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  generateSecret,
  generateToken,
  hashToken,
  signValue,
  totpUri,
  verifySignedValue,
  verifyTotp,
} from "./totp";

export const MFA_COOKIE = "ims_mfa_ok";
const MFA_COOKIE_MAX_AGE = 60 * 60 * 24 * 7; // 7 days

export async function createAuthToken(
  memberId: string,
  purpose: "setup" | "reset",
  createdBy: string | null,
  ttlHours = 24,
): Promise<string> {
  const raw = generateToken();
  const hash = hashToken(raw);
  const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000).toISOString();
  await pool().query(
    `delete from ims.auth_tokens where member_id = $1 and purpose = $2 and used_at is null`,
    [memberId, purpose],
  );
  await pool().query(
    `insert into ims.auth_tokens (member_id, purpose, token_hash, expires_at, created_by)
     values ($1, $2, $3, $4, $5)`,
    [memberId, purpose, hash, expiresAt, createdBy],
  );
  return `${appUrl()}/setup?token=${encodeURIComponent(raw)}`;
}

export async function lookupAuthToken(raw: string) {
  if (!raw || raw.length < 20) return null;
  const hash = hashToken(raw);
  const { rows } = await pool().query(
    `select t.id, t.member_id, t.purpose, t.expires_at, t.used_at,
            m.auth_user_id, m.full_name, p.email
       from ims.auth_tokens t
       join ims.members m on m.id = t.member_id
       left join ims.member_private p on p.member_id = m.id
      where t.token_hash = $1`,
    [hash],
  );
  const row = rows[0];
  if (!row || row.used_at || new Date(row.expires_at).getTime() < Date.now()) return null;
  return row as {
    id: string;
    member_id: string;
    purpose: "setup" | "reset";
    expires_at: string;
    auth_user_id: string | null;
    full_name: string;
    email: string | null;
  };
}

export async function markTokenUsed(tokenId: string) {
  await pool().query(`update ims.auth_tokens set used_at = now() where id = $1`, [tokenId]);
}

export async function getMfaStatus(memberId: string) {
  const [{ rows: mfaRows }, { rows: settingsRows }] = await Promise.all([
    pool().query(
      `select enabled, verified_at, coalesce(array_length(recovery_hashes, 1), 0) as recovery_left
         from ims.mfa_totp where member_id = $1`,
      [memberId],
    ),
    pool().query(`select coalesce(require_mfa, false) as require_mfa from ims.settings limit 1`),
  ]);
  return {
    enabled: Boolean(mfaRows[0]?.enabled),
    verifiedAt: (mfaRows[0]?.verified_at as string | null) ?? null,
    recoveryLeft: Number(mfaRows[0]?.recovery_left ?? 0),
    required: Boolean(settingsRows[0]?.require_mfa),
  };
}

export async function beginMfaSetup(memberId: string, account: string) {
  const { rows } = await pool().query(`select org_name from ims.settings limit 1`);
  const issuer = rows[0]?.org_name ? `${rows[0].org_name} IMS` : "IRIS IMS";
  const secret = generateSecret();
  const enc = encryptSecret(secret);
  await pool().query(
    `insert into ims.mfa_totp (member_id, secret_enc, enabled, verified_at, recovery_hashes, updated_at)
     values ($1, $2, false, null, '{}', now())
     on conflict (member_id) do update
       set secret_enc = excluded.secret_enc,
           enabled = false,
           verified_at = null,
           recovery_hashes = '{}',
           updated_at = now()`,
    [memberId, enc],
  );
  return { secret, uri: totpUri(secret, account, issuer) };
}

export async function confirmMfaSetup(memberId: string, code: string): Promise<string[] | null> {
  const { rows } = await pool().query(
    `select secret_enc from ims.mfa_totp where member_id = $1`,
    [memberId],
  );
  if (!rows[0]?.secret_enc) return null;
  const secret = decryptSecret(rows[0].secret_enc);
  if (!verifyTotp(secret, code)) return null;
  const recoveryCodes = generateRecoveryCodes(8);
  const recoveryHashes = recoveryCodes.map((c) => hashToken(c.replace(/[^A-Z0-9]/gi, "").toUpperCase()));
  await pool().query(
    `update ims.mfa_totp
        set enabled = true, verified_at = now(), recovery_hashes = $2, updated_at = now()
      where member_id = $1`,
    [memberId, recoveryHashes],
  );
  return recoveryCodes;
}

export async function verifyMfaCode(memberId: string, rawCode: string): Promise<{ ok: boolean; usedRecovery: boolean }> {
  const { rows } = await pool().query(
    `select secret_enc, enabled, recovery_hashes from ims.mfa_totp where member_id = $1`,
    [memberId],
  );
  const row = rows[0];
  if (!row || !row.enabled) return { ok: true, usedRecovery: false };
  const secret = decryptSecret(row.secret_enc);
  if (verifyTotp(secret, rawCode)) return { ok: true, usedRecovery: false };

  // Fallback: check one-time backup recovery code
  const normalized = rawCode.replace(/[^A-Z0-9]/gi, "").toUpperCase();
  if (normalized.length === 8) {
    const h = hashToken(normalized);
    const hashes: string[] = row.recovery_hashes ?? [];
    if (hashes.includes(h)) {
      const remaining = hashes.filter((x) => x !== h);
      await pool().query(
        `update ims.mfa_totp set recovery_hashes = $2, updated_at = now() where member_id = $1`,
        [memberId, remaining],
      );
      return { ok: true, usedRecovery: true };
    }
  }
  return { ok: false, usedRecovery: false };
}

export async function resetMfa(memberId: string) {
  await pool().query(`delete from ims.mfa_totp where member_id = $1`, [memberId]);
}

export async function setMfaVerifiedCookie(uid: string) {
  const store = await cookies();
  const payload = `${uid}:${Date.now()}`;
  const value = signValue(payload);
  store.set(MFA_COOKIE, value, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MFA_COOKIE_MAX_AGE,
  });
}

export async function clearMfaVerifiedCookie() {
  const store = await cookies();
  store.set(MFA_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export async function isMfaVerified(uid: string): Promise<boolean> {
  const store = await cookies();
  const raw = store.get(MFA_COOKIE)?.value;
  if (!raw) return false;
  const payload = verifySignedValue(raw);
  if (!payload) return false;
  const [cookieUid, iatStr] = payload.split(":");
  if (cookieUid !== uid) return false;
  const iat = Number(iatStr);
  if (!Number.isFinite(iat)) return false;
  return Date.now() - iat < MFA_COOKIE_MAX_AGE * 1000;
}
