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

  if (status.enabled && (await isMfaVerified(session.uid))) {
    redirect("/");
  }

  if (status.enabled) {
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

  if (!status.required && setup !== "1") {
    redirect("/");
  }

  const { secret, uri } = await beginMfaSetup(session.me.id, session.email);
  const qrDataUrl = await QRCode.toDataURL(uri, { width: 200, margin: 1 });

  return (
    <AuthFrame
      title="Set up authenticator app"
      sub={
        status.required
          ? "Your club requires two-factor authentication before you can continue."
          : "Scan this QR code with your authenticator app, then enter the 6-digit code."
      }
    >
      <MfaEnrollForm qrDataUrl={qrDataUrl} formattedSecret={formatSecret(secret)} />
      <form method="post" action="/auth/signout" className="mt-4">
        <button className="link text-[12.5px]">Sign out</button>
      </form>
    </AuthFrame>
  );
}
