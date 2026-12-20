"use client";
import { useActionState } from "react";
import { completeSetup, type State } from "@/app/actions";
import { Message } from "@/components/form";

export function SetupForm({ token, purpose }: { token: string; purpose: "setup" | "reset" }) {
  const [state, action, busy] = useActionState<State, FormData>(completeSetup, {});
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="token" value={token} />
      <label className="field">
        <span>New password</span>
        <input
          className="input"
          name="password"
          type="password"
          minLength={10}
          autoComplete="new-password"
          required
        />
        <span className="font-normal text-muted">At least 10 characters.</span>
      </label>
      <label className="field">
        <span>Repeat new password</span>
        <input
          className="input"
          name="confirm"
          type="password"
          minLength={10}
          autoComplete="new-password"
          required
        />
      </label>
      <Message state={state} />
      <button className="btn btn-primary h-9" disabled={busy}>
        {busy ? "Saving…" : purpose === "setup" ? "Set password" : "Update password"}
      </button>
    </form>
  );
}
