"use client";
import Link from "next/link";
import { useActionState } from "react";
import { disableMfaAction, type State } from "@/app/actions";
import { Message } from "./form";

export function MfaSettingsPanel({
  enabled,
  required,
  recoveryLeft,
}: {
  enabled: boolean;
  required: boolean;
  recoveryLeft: number;
}) {
  const [state, disableAction, busy] = useActionState<State, FormData>(disableMfaAction, {});

  return (
    <div className="max-w-md space-y-3 p-4">
      <div className="flex items-center gap-2 text-[13px]">
        <span>Status:</span>
        <span
          className={`chip ${enabled ? "bg-[var(--ok-soft)] text-[var(--ok)]" : "bg-[var(--idle-soft)] text-muted"}`}
        >
          {enabled ? "Enabled" : "Not set up"}
        </span>
        {required && (
          <span className="chip bg-[var(--warn-soft)] text-[var(--warn)]">
            Required by club
          </span>
        )}
      </div>

      {enabled ? (
        <>
          <p className="text-[12.5px] text-muted">
            Your account is protected with an authenticator app (TOTP). You have{" "}
            <b className="text-text">{recoveryLeft}</b> backup recovery code
            {recoveryLeft === 1 ? "" : "s"} remaining.{" "}
            {required
              ? "New phone? Ask an administrator to reset your 2FA, then set it up again."
              : "New phone? Turn 2FA off, then set it up again."}
          </p>
          <div className="flex flex-wrap gap-2">
            {!required && (
              <form action={disableAction}>
                <button className="btn btn-sm text-[var(--bad)]" disabled={busy}>
                  {busy ? "Disabling…" : "Turn off 2FA"}
                </button>
              </form>
            )}
          </div>
        </>
      ) : (
        <>
          <p className="text-[12.5px] text-muted">
            Add an extra layer of security using Google Authenticator, Microsoft Authenticator, or Authy.
          </p>
          <Link href="/mfa?setup=1" className="btn btn-primary btn-sm">
            Set up authenticator app
          </Link>
        </>
      )}

      <Message state={state} />
      {state.ok && <p role="status" className="text-[12.5px] text-[var(--ok)]">{state.ok}</p>}
    </div>
  );
}
