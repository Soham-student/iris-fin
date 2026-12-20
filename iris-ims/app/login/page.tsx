import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { AuthFrame } from "@/components/auth-frame";
import { LoginForm } from "./form";

const NOTES: Record<string, string> = {
  unlinked: "This login is not linked to a club member. Ask an administrator.",
  google_denied: "Google sign-in was not allowed. Use the Google account with the email your administrator added, or sign in with your password.",
  google_failed: "Could not start Google sign-in. Try again, or use your password.",
  link_expired: "That link has expired or was already used. Ask an administrator for a new setup link.",
};

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const session = await getSession();
  if (session?.me) redirect("/");
  const { error, notice } = await searchParams;
  return (
    <AuthFrame title="Sign in" sub="Use your club account to continue.">
      {notice === "password_set" && <p role="status" className="mb-4 rounded-md border border-[var(--ok)]/40 bg-[var(--ok-soft)] px-3 py-2">Your password has been saved. Sign in with your email and new password (or Google).</p>}
      {error && NOTES[error] && <p role="alert" className="mb-4 rounded-md border border-[var(--warn)]/50 bg-[var(--warn-soft)] px-3 py-2">{NOTES[error]}</p>}
      <LoginForm />
    </AuthFrame>
  );
}
