/** Shared frame for the signed-out pages: the IRIS logo on a navy panel beside the form. */
export function AuthFrame({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh md:grid-cols-[minmax(320px,2fr)_3fr]">
      <aside className="hidden place-items-center bg-side p-10 md:grid">
        {/* the logo is black on transparent: inverted to white for the navy panel */}
        <img src="/logo-svg.svg" alt="IRIS" className="w-full max-w-sm brightness-0 invert" />
      </aside>
      <section className="grid place-items-center p-6">
        <div className="w-full max-w-[22rem]">
          <img src="/logo-svg.svg" alt="IRIS" className="mb-4 h-16 w-auto md:hidden dark:brightness-0 dark:invert" />
          <h1 className="text-[22px] font-semibold tracking-tight">{title}</h1>
          {sub && <p className="mb-5 mt-1 text-muted">{sub}</p>}
          {children}
        </div>
      </section>
    </main>
  );
}
