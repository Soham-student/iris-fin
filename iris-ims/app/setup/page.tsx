import Link from "next/link";
import { AuthFrame } from "@/components/auth-frame";
import { lookupAuthToken } from "@/lib/inhouse-auth";
import { SetupForm } from "./form";

export const dynamic = "force-dynamic";

export default async function SetupPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  const row = token ? await lookupAuthToken(token) : null;

  if (!row) {
    return (
      <AuthFrame
        title="Link expired or invalid"
        sub="This setup link has already been used or has expired."
      >
        <p className="mb-4 text-[13px] text-muted">
          Ask your club administrator to generate a new setup or reset link from your member profile.
        </p>
        <Link href="/login" className="btn btn-primary h-9 w-full justify-center">
          Back to sign in
        </Link>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame
      title={row.purpose === "setup" ? "Set up your password" : "Reset your password"}
      sub={`${row.full_name}${row.email ? ` · ${row.email}` : ""}`}
    >
      <SetupForm token={token!} purpose={row.purpose} />
      <Link href="/login" className="link mt-4 inline-block text-[12.5px]">
        Back to sign in
      </Link>
    </AuthFrame>
  );
}
