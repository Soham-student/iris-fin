import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { LoginForm } from "./form";

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await getSession();
  if (session?.me) redirect("/");
  const { error } = await searchParams;
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <div className="panel w-full max-w-80 p-5">
        <div className="mb-4 flex items-center gap-2">
          <span className="grid size-8 place-items-center rounded bg-accent text-xs font-bold text-white">IR</span>
          <div><div className="font-semibold">IRIS Management System</div><div className="text-muted">Sign in to continue</div></div>
        </div>
        {error === "unlinked" && <p className="mb-3 text-amber-600">This login is not linked to a club member. Ask an administrator.</p>}
        <LoginForm />
      </div>
    </main>
  );
}
