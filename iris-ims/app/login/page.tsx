import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { AuthFrame } from "@/components/auth-frame";
import { LoginForm } from "./form";

const NOTES: Record<string, string> = {
  unlinked: "This login is not linked to a club member. Ask an administrator.",
  google_denied: "Google sign-in was not allowed. Use the Google account with the email your administrator added, or sign in with your password.",
  google_failed: "Could not start Google sign-in. Try again, or use your password.",
  link_expired: "That link has expired or was already used. Use “Forgot password?” to get a new one.",
};

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await getSession();
  if (session?.me) redirect("/");
  const { error } = await searchParams;
  return (
    <AuthFrame title="Sign in" sub="Use your club account to continue.">
      {error && NOTES[error] && <p role="alert" className="mb-4 rounded-md border border-[var(--warn)]/50 bg-[var(--warn-soft)] px-3 py-2">{NOTES[error]}</p>}
      <LoginForm />
    </AuthFrame>
  );
}
