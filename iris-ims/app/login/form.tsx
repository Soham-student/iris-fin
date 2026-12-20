"use client";
import Link from "next/link";
import { useActionState } from "react";
import { login, googleLogin, type State } from "@/app/actions";
import { Message } from "@/components/form";

export function LoginForm() {
  const [state, action, busy] = useActionState<State, FormData>(login, {});
  return (
    <div className="flex flex-col gap-3">
      <form action={action} className="flex flex-col gap-3">
        <label className="field"><span>Email</span><input className="input" name="email" type="email" autoComplete="username" required /></label>
        <label className="field"><span>Password</span><input className="input" name="password" type="password" autoComplete="current-password" required /></label>
        <Message state={state} />
        <button className="btn btn-primary h-9" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
        <Link href="/forgot-password" className="link self-start text-[12.5px]">Forgot password?</Link>
      </form>
      <div className="flex items-center gap-2 text-[12.5px] text-muted"><span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" /></div>
      <form action={googleLogin}><button className="btn h-9 w-full">Continue with Google</button></form>
      <p className="text-[12.5px] text-muted">Accounts are created by the club administrator. Google works with the email your administrator added.</p>
    </div>
  );
}
