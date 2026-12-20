import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { requireSessionNoMfa } from "@/lib/auth";
import { AuthFrame } from "@/components/auth-frame";
import { beginMfaSetup, getMfaStatus, isMfaVerified } from "@/lib/inhouse-auth";
import { formatSecret } from "@/lib/totp";
import { MfaVerifyForm, MfaEnrollForm } from "./form";

export const dynamic = "force-dynamic";

export default async function MfaPage({
  searchParams,
}: {
  searchParams: Promise<{ setup?: string }>;
}) {
  const session = await requireSessionNoMfa();
  const { setup } = await searchParams;
  const status = await getMfaStatus(session.me.id);

  // Turning 2FA on re-renders this page: stay on it, so the form can show the backup codes it was just given.
  const done = status.enabled && (await isMfaVerified(session.uid));
  if (done && setup !== "1") redirect("/");

  if (status.enabled && !done) {
    return (
      <AuthFrame
        title="Two-factor verification"
        sub="Open your authenticator app (Google Authenticator, Microsoft Authenticator, or Authy) and enter the 6-digit code."
      >
        <MfaVerifyForm />
        <form method="post" action="/auth/signout" className="mt-4">
          <button className="link text-[12.5px]">Sign out and use another account</button>
        </form>
      </AuthFrame>
    );
  }

  if (setup !== "1") redirect(status.required ? "/mfa?setup=1" : "/");

  let enrol: { qrDataUrl: string; formattedSecret: string } | null = null;
  if (!done) {
    const { secret, uri } = await beginMfaSetup(session.me.id, session.email);
    enrol = { qrDataUrl: await QRCode.toDataURL(uri, { width: 200, margin: 1 }), formattedSecret: formatSecret(secret) };
  }

  return (
    <AuthFrame
      title={done ? "Authenticator app is on" : "Set up authenticator app"}
      sub={
        done
          ? "You will be asked for a code when you sign in."
          : status.required
          ? "Your club requires two-factor authentication before you can continue."
          : "Scan this QR code with your authenticator app, then enter the 6-digit code."
      }
    >
      <MfaEnrollForm enrol={enrol} />
      <form method="post" action="/auth/signout" className="mt-4">
        <button className="link text-[12.5px]">Sign out</button>
      </form>
    </AuthFrame>
  );
}
