import { NextResponse, type NextRequest } from "next/server";
import { userClient } from "@/lib/supabase";

/** Landing page for email invitations: exchanges the one-time token for a session. */
export async function GET(request: NextRequest) {
  const token_hash = request.nextUrl.searchParams.get("token_hash");
  const type = request.nextUrl.searchParams.get("type") as "invite" | "recovery" | null;
  if (token_hash && type) {
    const { error } = await (await userClient()).auth.verifyOtp({ token_hash, type });
    if (!error) return NextResponse.redirect(new URL("/settings?tab=account", request.url));
  }
  return NextResponse.redirect(new URL("/login", request.url));
}
