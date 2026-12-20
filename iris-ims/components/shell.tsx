"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  Activity,
  Banknote,
  ChevronDown,
  ChevronRight,
  Boxes,
  FileText,
  FolderKanban,
  HandCoins,
  LayoutDashboard,
  LogOut,
  ListTree,
  Menu,
  Moon,
  PanelLeft,
  PiggyBank,
  Receipt,
  Settings,
  Store,
  Sun,
  UserRound,
  Users,
  Wallet,
} from "lucide-react";

type Item = readonly [string, string, typeof Users];
const GROUPS: { label: string | null; items: Item[] }[] = [
  { label: null, items: [["/", "Overview", LayoutDashboard]] },
  { label: "Procurement", items: [["/purchases", "Purchases", Receipt], ["/suppliers", "Suppliers", Store]] },
  { label: "Finance", items: [["/ledger", "Financial Ledger", Banknote], ["/reimbursements", "Reimbursements", HandCoins], ["/contributions", "Contributions", PiggyBank], ["/budgets", "Budgets", Wallet]] },
  { label: "Inventory and projects", items: [["/inventory", "Inventory", Boxes], ["/bom", "Bill of Materials", ListTree], ["/projects", "Projects / Events", FolderKanban]] },
  { label: "Organisation", items: [["/members", "Members", Users], ["/documents", "Documents", FileText]] },
  { label: "Administration", items: [["/activity", "Logs", Activity], ["/settings", "Settings", Settings]] },
];
const ALL = GROUPS.flatMap((g) => g.items);

const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {}
};

/** The signed-in person: opens a small menu with their profile (Settings) and sign out. */
function ProfileMenu({ user, roles }: { user: string; roles: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    addEventListener("mousedown", away);
    addEventListener("keydown", esc);
    return () => { removeEventListener("mousedown", away); removeEventListener("keydown", esc); };
  }, [open]);
  const initials = user.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  const item = "flex h-9 w-full items-center gap-2.5 px-3 text-left hover:bg-hover";
  return (
    <div ref={box} className='relative'>
      <button
        type='button'
        aria-haspopup='menu'
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className='flex items-center gap-2 rounded-md py-1 pl-1 pr-2 transition-colors hover:bg-hover'>
        <span className='grid size-8 place-items-center rounded-full bg-accent-soft text-[12px] font-semibold text-accent'>{initials}</span>
        <span className='hidden min-w-0 text-left leading-tight sm:block'>
          <span className='block max-w-40 truncate font-medium'>{user}</span>
          <span className='block max-w-40 truncate text-[11.5px] text-muted'>{roles}</span>
        </span>
        <ChevronDown size={14} className='text-muted' />
      </button>
      {open && (
        <div role='menu' className='absolute right-0 top-full z-40 mt-1 w-52 overflow-hidden rounded-md border border-line-strong bg-panel py-1 shadow-[0_8px_24px_-8px_rgb(10_20_35/0.3)]'>
          <Link role='menuitem' href='/settings?tab=account' className={item} onClick={() => setOpen(false)}>
            <UserRound size={15} className='text-muted' /> My profile
          </Link>
          <div className='border-t border-line [&_form]:w-full'>
            <form method='post' action='/auth/signout'>
              <button className={`${item} text-[var(--bad)]`}>
                <LogOut size={15} /> Sign out
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

const crumbOf = (path: string) => {
  const hit = ALL.filter(([h]) => (h === "/" ? path === "/" : path.startsWith(h))).sort((a, b) => b[0].length - a[0].length)[0];
  const rest = hit && hit[0] !== "/" ? path.slice(hit[0].length).split("/").filter(Boolean) : [];
  const tail = rest.at(-1) === "new" ? "New" : rest.at(-1) === "edit" ? "Edit" : rest.length ? "Details" : null;
  return { hit, tail };
};

export function Shell({
  org,
  logo,
  user,
  roles,
  readOnly,
  demo,
  perms,
  active,
  children,
}: {
  org: string;
  logo: string | null;
  user: string;
  roles: string;
  readOnly: boolean;
  demo: boolean;
  perms: string[];
  active: boolean;
  children: React.ReactNode;
}) {
  const path = usePathname();
  const can = (...list: string[]) => ["*", ...list].some((p) => perms.includes(p));
  // tidiness, not protection: these pages check access themselves
  const hidden = [!can("purchases.manage") && "/suppliers", !can("finance.view", "projects.manage") && "/budgets"];
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [dark, setDark] = useState(false);
  useEffect(() => {
    setCollapsed(read("ims-nav") === "1");
    setDark(document.documentElement.classList.contains("dark"));
  }, []);
  useEffect(() => setDrawer(false), [path]);
  useEffect(() => {
    if (!drawer) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setDrawer(false);
    addEventListener("keydown", esc);
    return () => removeEventListener("keydown", esc);
  }, [drawer]);
  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    write("ims-theme", next ? "dark" : "light");
  };
  const { hit, tail } = crumbOf(path);

  return (
    <div className='flex min-h-dvh'>
      {drawer && (
        <button
          aria-label='Close menu'
          className='fixed inset-0 z-20 bg-black/50 md:hidden'
          onClick={() => setDrawer(false)}
        />
      )}
      <aside
        className={`fixed inset-y-0 z-30 flex shrink-0 flex-col bg-side text-side-text transition-[width,transform] duration-200 md:sticky md:top-0 md:h-dvh md:translate-x-0 ${drawer ? "translate-x-0" : "-translate-x-full max-md:invisible"} ${collapsed ? "w-56 md:w-14" : "w-56"}`}>
        <div className='flex h-14 items-center gap-2.5 border-b border-side-line px-3'>
          {logo ? (
            <img src={logo} alt='' className='size-8 rounded bg-white object-contain p-0.5' />
          ) : (
            collapsed && (
              <span className='hidden w-full text-center text-[17px] font-extrabold text-white md:block' aria-hidden>
                {org.slice(0, 1).toUpperCase()}
              </span>
            )
          )}
          <span className={`min-w-0 leading-tight ${collapsed ? "md:hidden" : ""}`}>
            <span className='block truncate text-[15px] font-extrabold uppercase tracking-wide text-white'>{org}</span>
            <span className='block truncate text-[11.5px]'>Management System</span>
          </span>
        </div>
        <nav className='flex-1 overflow-y-auto px-2 py-2' aria-label='Main'>
          {GROUPS.map((g) => {
            const items = g.items.filter(([href]) => !hidden.includes(href));
            if (!items.length) return null;
            return (
              <div key={g.label ?? "top"} className='mb-1'>
                {g.label && (
                  <div className={`px-2 pb-0.5 pt-1.5 text-[11.5px] font-medium text-side-text/70 ${collapsed ? "md:hidden" : ""}`}>{g.label}</div>
                )}
                {items.map(([href, label, Icon]) => {
                  const on = href === "/" ? path === "/" : path.startsWith(href);
                  return (
                    <Link
                      key={href}
                      href={href}
                      title={label}
                      aria-current={on ? "page" : undefined}
                      className={`flex h-[30px] items-center gap-2.5 rounded-[5px] px-2 transition-colors duration-150 ${on ? "bg-side-hover font-medium text-white" : "hover:bg-side-hover hover:text-white"}`}>
                      <Icon size={15} className='shrink-0' />
                      <span className={collapsed ? "md:hidden" : ""}>{label}</span>
                    </Link>
                  );
                })}
              </div>
            );
          })}
        </nav>
        <button
          className='hidden h-10 items-center gap-2.5 border-t border-side-line px-4 hover:text-white md:flex'
          onClick={() => {
            write("ims-nav", collapsed ? "0" : "1");
            setCollapsed(!collapsed);
          }}
          aria-label='Collapse sidebar'
          aria-expanded={!collapsed}>
          <PanelLeft size={15} /> {!collapsed && "Collapse"}
        </button>
      </aside>
      <div className='min-w-0 flex-1'>
        <header className='sticky top-0 z-10 flex h-14 items-center justify-between gap-2 border-b border-line bg-panel px-3 md:px-6'>
          <button
            className='btn md:hidden'
            onClick={() => setDrawer(true)}
            aria-label='Open menu'>
            <Menu size={15} />
          </button>
          <nav aria-label='Breadcrumb' className='hidden items-center gap-1.5 text-muted md:flex'>
            <span>{org}</span>
            {hit && (
              <>
                <ChevronRight size={13} />
                {tail ? <Link href={hit[0]} className='hover:text-text'>{hit[1]}</Link> : <span className='font-medium text-text'>{hit[1]}</span>}
              </>
            )}
            {tail && (
              <>
                <ChevronRight size={13} />
                <span className='font-medium text-text'>{tail}</span>
              </>
            )}
          </nav>
          <div className='flex min-w-0 items-center gap-2'>
            {readOnly && <span className='chip hidden bg-[var(--idle-soft)] text-muted sm:inline-flex' title='You can view records and record your own payments.'>Read-only access</span>}
            <button
              className='btn'
              onClick={toggleTheme}
              aria-label='Toggle light or dark mode'>
              {dark ? <Sun size={14} /> : <Moon size={14} />}
            </button>
            <ProfileMenu user={user} roles={roles} />
          </div>
        </header>
        {demo && (
          <div className='border-b border-[var(--warn)]/40 bg-[var(--warn-soft)] px-3 py-1.5 md:px-6'>
            <b>Demonstration data.</b> Anything you record now is deleted with
            it.{" "}
            {can("settings.manage") && (
              <>
                Remove it in{" "}
                <Link className='link' href='/settings?tab=data'>
                  Settings → Data
                </Link>{" "}
                before real use.
              </>
            )}
          </div>
        )}
        {!active && (
          <div className='border-b border-[var(--warn)]/40 bg-[var(--warn-soft)] px-3 py-1.5 md:px-6'>
            <b>Your membership is not active.</b> You can still see your own past payments. Ask an administrator to
            change this.
          </div>
        )}
        <main className='mx-auto max-w-[1440px] p-3 md:p-6'>{children}</main>
      </div>
    </div>
  );
}
