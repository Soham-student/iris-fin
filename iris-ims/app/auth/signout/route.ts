import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { userClient } from "@/lib/supabase";
import { withUser } from "@/lib/db";

/**
 * Signs the person out. It is a plain form post, so it works even if the page's scripts have not loaded,
 * and it never gets stuck: the audit entry and the Supabase call are best effort, and the sign-in cookies
 * are always removed.
 */
export async function POST(request: NextRequest) {
  const store = await cookies();
  const client = await userClient();
  try {
    const { data } = await client.auth.getUser();
    if (data.user) await withUser(data.user.id, (q) => q("select ims.log_auth_event($1)", ["sign_out"]));
  } catch {
    // an audit failure must not keep someone signed in
  }
  try {
    await client.auth.signOut();
  } catch {
    // the cookies are cleared below either way
  }
  const response = NextResponse.redirect(new URL("/login", request.url), 303);
  for (const { name } of store.getAll())
    if (name.startsWith("sb-") || name === "ims_mfa_ok")
      response.cookies.set(name, "", { maxAge: 0, path: "/" });
  return response;
}
