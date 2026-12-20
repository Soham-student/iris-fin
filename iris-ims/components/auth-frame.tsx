/** Shared frame for the signed-out pages: the IRIS logo on the club colour beside the form. */
export function AuthFrame({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh md:grid-cols-2">
      <aside className="hidden place-items-center bg-hero p-10 md:grid">
        {/* the logo is black on transparent: inverted to white for the coloured panel */}
        <img src="/logo-svg.svg" alt="IRIS" className="w-full max-w-xl brightness-0 invert" />
      </aside>
      <section className="grid place-items-center p-6">
        <div className="w-full max-w-[22rem]">
          <img src="/logo-svg.svg" alt="IRIS" className="mb-8 -ml-4 h-24 w-auto md:hidden dark:brightness-0 dark:invert" />
          <h1 className="display text-[32px]">{title}</h1>
          {sub && <p className="mt-2 mb-6 text-muted">{sub}</p>}
          {children}
        </div>
      </section>
    </main>
  );
}
