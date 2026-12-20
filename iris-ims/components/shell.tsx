"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  Activity,
  Banknote,
  ChevronLeft,
  ChevronsUpDown,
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
function ProfileMenu({ user, roles, collapsed }: { user: string; roles: string; collapsed: boolean }) {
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
        aria-label={`Account: ${user}`}
        onClick={() => setOpen(!open)}
        className={`flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left transition-colors hover:bg-hover ${collapsed ? "md:justify-center" : ""}`}>
        <span className='grid size-8 shrink-0 place-items-center rounded-full bg-accent-soft text-[12.5px] font-semibold text-accent'>{initials}</span>
        <span className={`min-w-0 flex-1 leading-tight ${collapsed ? "md:hidden" : ""}`}>
          <span className='block truncate font-medium'>{user}</span>
          <span className='block truncate text-[12.5px] text-muted' title={roles}>{roles}</span>
        </span>
        <ChevronsUpDown size={14} className={`shrink-0 text-muted ${collapsed ? "md:hidden" : ""}`} />
      </button>
      {open && (
        <div role='menu' className='absolute bottom-full left-0 z-40 mb-1.5 w-56 overflow-hidden rounded-lg border border-line-strong bg-panel py-1 shadow-[0_8px_24px_-8px_rgb(10_12_20/0.3)]'>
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

const Logo = ({ logo, org, className }: { logo: string | null; org: string; className: string }) =>
  logo
    ? <img src={logo} alt={org} className={`rounded bg-white object-contain ${className}`} />
    : <img src='/logo-header.svg' alt={org} className={`w-auto dark:invert ${className}`} />; // the club's logo is black on transparent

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
  // below a section's own page: show the way back to it
  const hit = ALL.find(([h]) => h !== "/" && path.startsWith(h));
  const detail = hit && path !== hit[0];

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
        className={`fixed inset-y-0 z-30 flex shrink-0 flex-col border-r border-line bg-panel transition-[width,transform] duration-200 md:sticky md:top-0 md:h-dvh md:translate-x-0 ${drawer ? "translate-x-0" : "-translate-x-full max-md:invisible"} ${collapsed ? "w-64 md:w-16" : "w-64"}`}>
        <Link href='/' className={`flex h-[72px] shrink-0 items-center gap-3 px-5 ${collapsed ? "md:px-2" : ""}`} title={org}>
          <Logo logo={logo} org={org} className={collapsed ? "h-9 md:h-auto md:w-full" : "h-9"} />
          <span className={`min-w-0 text-[12.5px] leading-tight text-muted ${collapsed ? "md:hidden" : ""}`}>
            {logo && <span className='block truncate text-[15px] font-semibold text-text'>{org}</span>}
            Management<br />System
          </span>
        </Link>
        <nav className='flex-1 overflow-y-auto px-3 pb-3' aria-label='Main'>
          {GROUPS.map((g) => {
            const items = g.items.filter(([href]) => !hidden.includes(href));
            if (!items.length) return null;
            return (
              <div key={g.label ?? "top"} className='mb-2'>
                {g.label && (
                  <div className={`px-2.5 pt-1.5 pb-1 text-[12.5px] text-muted ${collapsed ? "md:hidden" : ""}`}>{g.label}</div>
                )}
                {items.map(([href, label, Icon]) => {
                  const on = href === "/" ? path === "/" : path.startsWith(href);
                  return (
                    <Link
                      key={href}
                      href={href}
                      title={label}
                      aria-current={on ? "page" : undefined}
                      className={`flex h-8 items-center gap-2.5 rounded-lg px-2.5 font-medium transition-colors duration-150 max-md:h-10 ${collapsed ? "md:justify-center md:px-0" : ""} ${on ? "bg-accent text-[var(--accent-text)]" : "hover:bg-hover"}`}>
                      <Icon size={16} className={`shrink-0 ${on ? "" : "text-muted"}`} />
                      <span className={collapsed ? "md:hidden" : ""}>{label}</span>
                    </Link>
                  );
                })}
              </div>
            );
          })}
        </nav>
        <div className='border-t border-line p-2'>
          <ProfileMenu user={user} roles={readOnly ? `${roles} · read-only` : roles} collapsed={collapsed} />
          <div className={`mt-1 flex text-muted ${collapsed ? "md:flex-col" : ""}`}>
            <button
              className='flex h-8 flex-1 items-center justify-center gap-2 rounded-lg text-[13px] hover:bg-hover hover:text-text max-md:h-10'
              onClick={toggleTheme}
              aria-label={dark ? "Use light mode" : "Use dark mode"}>
              {dark ? <Sun size={15} /> : <Moon size={15} />}
              <span className={collapsed ? "md:hidden" : ""}>{dark ? "Light" : "Dark"}</span>
            </button>
            <button
              className='hidden h-8 flex-1 items-center justify-center gap-2 rounded-lg text-[13px] hover:bg-hover hover:text-text md:flex'
              onClick={() => {
                write("ims-nav", collapsed ? "0" : "1");
                setCollapsed(!collapsed);
              }}
              aria-label={collapsed ? "Widen sidebar" : "Narrow sidebar"}
              aria-expanded={!collapsed}>
              <PanelLeft size={15} /> {!collapsed && "Narrow"}
            </button>
          </div>
        </div>
      </aside>
      <div className='min-w-0 flex-1'>
        <header className='sticky top-0 z-10 flex h-14 items-center gap-3 border-b border-line bg-panel px-3 md:hidden'>
          <button className='btn px-2.5' onClick={() => setDrawer(true)} aria-label='Open menu'>
            <Menu size={18} />
          </button>
          <Logo logo={logo} org={org} className='h-7' />
        </header>
        {demo && (
          <div className='border-b border-[var(--warn)]/40 bg-[var(--warn-soft)] px-4 py-2 text-[13.5px] md:px-8'>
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
          <div className='border-b border-[var(--warn)]/40 bg-[var(--warn-soft)] px-4 py-2 text-[13.5px] md:px-8'>
            <b>Your membership is not active.</b> You can still see your own past payments. Ask an administrator to
            change this.
          </div>
        )}
        <main className='mx-auto max-w-[1360px] px-4 py-5 md:px-8 md:py-8'>
          {detail && (
            <Link href={hit[0]} className='mb-3 inline-flex items-center gap-1 font-medium text-muted hover:text-text'>
              <ChevronLeft size={16} /> {hit[1]}
            </Link>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
