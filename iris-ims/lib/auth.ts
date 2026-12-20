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

export async function requireSession() {
  const session = await requireSessionNoMfa();
  try {
    const mfa = await getMfaStatus(session.me.id);
    if (mfa.enabled && !(await isMfaVerified(session.uid))) {
      redirect("/mfa");
    }
    if (!mfa.enabled && mfa.required) {
      redirect("/mfa?setup=1");
    }
  } catch (e: any) {
    // Allow Next.js redirect signals to propagate; gracefully skip only if migration 0014 is not yet applied
    if (e?.digest?.startsWith("NEXT_REDIRECT")) throw e;
    if (e?.code !== "42P01" && e?.code !== "42703") throw e;
  }
  return session;
}

/** For pages: session plus a database runner scoped to the user. */
export async function ctx() {
  const session = await requireSession();
  return { ...session, db: <T>(fn: (q: Q) => Promise<T>) => withUser(session.uid, fn) };
}
