import Link from "next/link";
import { AuthFrame } from "@/components/auth-frame";

export default function ForgotPassword() {
  return (
    <AuthFrame
      title="Reset your password"
      sub="Ask your club administrator to generate a one-time password reset link from your member profile — or sign in with Google if your email matches."
    >
      <p className="mb-4 rounded-md border border-line bg-panel-head px-3 py-2 text-[12.5px] text-muted">
        This site uses in-house setup and reset links instead of sending password emails.
      </p>
      <Link href="/login" className="btn btn-primary h-9 w-full justify-center">
        Back to sign in
      </Link>
    </AuthFrame>
  );
}
