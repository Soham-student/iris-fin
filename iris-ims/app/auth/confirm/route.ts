import { NextResponse, type NextRequest } from "next/server";
import { userClient } from "@/lib/supabase";

const TYPES = ["invite", "recovery", "email", "magiclink"] as const;
type Type = (typeof TYPES)[number];

/**
 * Landing page for emailed links. The GET only shows a button: mail scanners that open links cannot use up the
 * one-time token. The button (POST) signs the person in and sends them to choose a password.
 */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const token = q.get("token_hash") ?? "";
  const type = q.get("type") ?? "";
  if (!/^[\w-]+$/.test(token) || !TYPES.includes(type as Type)) return NextResponse.redirect(new URL("/login", request.url));
  const heading = type === "invite" ? "Welcome. Set up your account" : "Reset your password";
  return new NextResponse(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${heading}</title>
<body style="font:14px system-ui;display:grid;place-items:center;min-height:100vh;margin:0">
<form method="post" style="text-align:center"><h1 style="font-size:18px">${heading}</h1>
<input type="hidden" name="token_hash" value="${token}"><input type="hidden" name="type" value="${type}">
<button style="font:inherit;padding:8px 18px;cursor:pointer">Continue</button></form>`,
    { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
  );
}

export async function POST(request: NextRequest) {
  const form = await request.formData();
  const token_hash = String(form.get("token_hash") ?? "");
  const type = String(form.get("type") ?? "") as Type;
  if (token_hash && TYPES.includes(type)) {
    const { error } = await (await userClient()).auth.verifyOtp({ token_hash, type });
    if (!error) return NextResponse.redirect(new URL(type === "invite" || type === "recovery" ? "/set-password" : "/", request.url), 303);
  }
  return NextResponse.redirect(new URL("/login?error=link_expired", request.url), 303);
}
