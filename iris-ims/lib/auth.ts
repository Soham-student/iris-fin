import { cache } from "react";
import { redirect } from "next/navigation";
import { userClient } from "./supabase";
import { withUser, type Q } from "./db";
import { getMfaStatus, isMfaVerified } from "./inhouse-auth";

export const getSession = cache(async () => {
  const supabase = await userClient();
  const { data } = await supabase.auth.getUser(); // verified with the auth server, not just the cookie
  if (!data.user) return null;
  const uid = data.user.id;
  const [me] = await withUser(uid, (q) =>
    q(
      `select m.id, m.full_name, m.code, m.status,
         array(select distinct unnest(r.permissions) from ims.member_roles mr join ims.roles r on r.id=mr.role_id where mr.member_id=m.id) as perms
       from ims.members m where m.auth_user_id=$1`,
      [uid],
    ),
  );
  const perms: string[] = me?.status === "active" ? me.perms : [];
  return {
    uid,
    email: data.user.email!,
    me: me as { id: string; full_name: string; code: string; status: string } | undefined,
    perms,
    can: (p: string) => perms.includes("*") || perms.includes(p),
    /** May raise a purchase: request permission, or anyone who manages purchases or finance. */
    canRequest: () => ["*", "purchases.request", "purchases.manage", "finance.manage"].some((p) => perms.includes(p)),
  };
});

/** Requires a signed-in Supabase user linked to a club member, without checking MFA (used by /mfa itself). */
export async function requireSessionNoMfa() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!session.me) redirect("/login?error=unlinked");
  return { ...session, me: session.me };
}

/** Where this person must go before using the app: to enter a code, to set one up, or nowhere (null). */
async function mfaStep(uid: string, memberId: string) {
  try {
    const mfa = await getMfaStatus(memberId);
    if (mfa.enabled) return (await isMfaVerified(uid)) ? null : "/mfa";
    return mfa.required ? "/mfa?setup=1" : null;
  } catch (e: any) {
    // skip only if migration 0014 is not yet applied
    if (e?.code !== "42P01" && e?.code !== "42703") throw e;
    return null;
  }
}

export async function requireSession() {
  const session = await requireSessionNoMfa();
  const step = await mfaStep(session.uid, session.me.id);
  if (step) redirect(step);
  return session;
}

/** For file and export routes: the same checks as requireSession, but null instead of a redirect. */
export async function getVerifiedSession() {
  const session = await getSession();
  if (!session?.me || (await mfaStep(session.uid, session.me.id))) return null;
  return { ...session, me: session.me };
}

/** For pages: session plus a database runner scoped to the user. */
export async function ctx() {
  const session = await requireSession();
  return { ...session, db: <T>(fn: (q: Q) => Promise<T>) => withUser(session.uid, fn) };
}
