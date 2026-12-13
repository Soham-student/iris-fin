"use client";
import { useActionState } from "react";
import { login, type State } from "@/app/actions";
import { Message } from "@/components/form";

export function LoginForm() {
  const [state, action, busy] = useActionState<State, FormData>(login, {});
  return (
    <form action={action} className="flex flex-col gap-3">
      <label className="field"><span>Email</span><input className="input" name="email" type="email" autoComplete="username" required /></label>
      <label className="field"><span>Password</span><input className="input" name="password" type="password" autoComplete="current-password" required /></label>
      <Message state={state} />
      <button className="btn btn-primary" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
      <p className="text-[11.5px] text-muted">Accounts are created by the club administrator.</p>
    </form>
  );
}
