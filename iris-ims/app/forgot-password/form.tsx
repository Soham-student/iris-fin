"use client";
import { useActionState } from "react";
import { requestReset, type State } from "@/app/actions";
import { Message } from "@/components/form";

export function ForgotForm() {
  const [state, action, busy] = useActionState<State, FormData>(requestReset, {});
  return (
    <form action={action} className="flex flex-col gap-3">
      <label className="field"><span>Email</span><input className="input" name="email" type="email" autoComplete="username" required /></label>
      <Message state={state} />
      {state.ok && <p role="status" className="text-[var(--ok)]">{state.ok}</p>}
      <button className="btn btn-primary h-9" disabled={busy}>{busy ? "Sending…" : "Send reset link"}</button>
    </form>
  );
}
