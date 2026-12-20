"use client";
import { useActionState } from "react";
import { verifyMfa, confirmMfaAction, type State } from "@/app/actions";
import { Message } from "@/components/form";

export function MfaVerifyForm() {
  const [state, action, busy] = useActionState<State, FormData>(verifyMfa, {});
  return (
    <form action={action} className="flex flex-col gap-3">
      <label className="field">
        <span>6-digit code (or backup code)</span>
        <input
          className="input text-center font-mono text-[16px] tracking-widest"
          name="code"
          inputMode="text"
          autoComplete="one-time-code"
          placeholder="123456"
          required
          autoFocus
        />
      </label>
      <Message state={state} />
      <button className="btn btn-primary h-9" disabled={busy}>
        {busy ? "Verifying…" : "Verify and continue"}
      </button>
    </form>
  );
}

/** `enrol` is null once the app is linked; the backup codes from that moment are then in `state`. */
export function MfaEnrollForm({ enrol }: { enrol: { qrDataUrl: string; formattedSecret: string } | null }) {
  const [state, action, busy] = useActionState<State, FormData>(confirmMfaAction, {});
  if (state.secret) {
    return (
      <div className="flex flex-col gap-3">
        <p className="rounded-md border border-[var(--ok)]/40 bg-[var(--ok-soft)] px-3 py-2 text-[var(--ok)]">
          Authenticator app enabled! Save these one-time backup codes somewhere safe.
        </p>
        <pre className="select-all whitespace-pre-wrap rounded-md border border-line bg-panel-head p-3 font-mono text-[12.5px]">
          {state.secret}
        </pre>
        <a href="/" className="btn btn-primary h-9 w-full justify-center">
          Continue to app
        </a>
      </div>
    );
  }
  if (!enrol) return <a href="/" className="btn btn-primary h-9 w-full justify-center">Continue to app</a>;
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="from" value="mfa" />
      <div className="flex flex-col items-center gap-2 rounded-md border border-line bg-white p-4">
        <img src={enrol.qrDataUrl} alt="Authenticator QR code" className="size-48" />
        <p className="text-[12.5px] text-neutral-600">
          Can&apos;t scan? Enter manually: <code className="font-mono font-semibold select-all">{enrol.formattedSecret}</code>
        </p>
      </div>
      <label className="field">
        <span>Enter the 6-digit code shown in your app</span>
        <input
          className="input text-center font-mono text-[16px] tracking-widest"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="123456"
          required
        />
      </label>
      <Message state={state} />
      <button className="btn btn-primary h-9" disabled={busy}>
        {busy ? "Confirming…" : "Enable authenticator app"}
      </button>
    </form>
  );
}
