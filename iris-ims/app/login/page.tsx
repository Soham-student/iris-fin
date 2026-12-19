import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { LoginForm } from "./form";

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await getSession();
  if (session?.me) redirect("/");
  const { error } = await searchParams;
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <div className="panel w-full max-w-sm p-7">
        <div className="mb-6 flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-lg bg-accent text-sm font-bold text-on-accent">IR</span>
          <div><h1 className="text-[17px] leading-tight font-semibold">IRIS Management System</h1><div className="text-muted">Sign in to continue</div></div>
        </div>
        {error === "unlinked" && <p className="mb-3 text-amber-600">This login is not linked to a club member. Ask an administrator.</p>}
        <LoginForm />
      </div>
    </main>
  );
}
