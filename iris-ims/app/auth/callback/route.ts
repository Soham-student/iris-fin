import { NextResponse, type NextRequest } from "next/server";
import { userClient } from "@/lib/supabase";
import { withUser } from "@/lib/db";

/** Where Google sends people back. Only members who already have a login get in (sign-ups are off in Supabase). */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  if (code) {
    const { data, error } = await (await userClient()).auth.exchangeCodeForSession(code);
    if (!error && data.user) {
      try {
        await withUser(data.user.id, (q) => q("select ims.log_auth_event($1)", ["sign_in"]));
      } catch {}   // a missing member record is reported by the app's own check on the next page
      return NextResponse.redirect(new URL("/", request.url));
    }
  }
  return NextResponse.redirect(new URL("/login?error=google_denied", request.url));
}
