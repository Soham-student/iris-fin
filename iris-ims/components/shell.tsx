"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Activity,
  Banknote,
  Boxes,
  FileText,
  FolderKanban,
  HandCoins,
  LayoutDashboard,
  ListTree,
  Menu,
  Moon,
  PanelLeft,
  PiggyBank,
  Receipt,
  Settings,
  Store,
  Sun,
  Users,
  Wallet,
} from "lucide-react";
import { ActionButton } from "./form";

const NAV = [
  ["/", "Overview", LayoutDashboard],
  ["/members", "Members", Users],
  ["/purchases", "Purchases", Receipt],
  ["/ledger", "Financial Ledger", Banknote],
  ["/fund", "Common Fund", PiggyBank],
  ["/reimbursements", "Reimbursements", HandCoins],
  ["/bom", "Bill of Materials", ListTree],
  ["/inventory", "Inventory", Boxes],
  ["/projects", "Projects", FolderKanban],
  ["/budgets", "Budgets", Wallet],
  ["/documents", "Documents", FileText],
  ["/suppliers", "Suppliers", Store],
  ["/activity", "Logs", Activity],
  ["/settings", "Settings", Settings],
] as const;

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

export function Shell({
  org,
  logoText,
  logo,
  user,
  demo,
  canManageSuppliers,
  children,
}: {
  org: string;
  logoText: string;
  logo: string | null;
  user: string;
  demo: boolean;
  canManageSuppliers: boolean;
  children: React.ReactNode;
}) {
  const path = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [dark, setDark] = useState(false);
  useEffect(() => {
    setCollapsed(read("ims-nav") === "1");
    setDark(document.documentElement.classList.contains("dark"));
  }, []);
  useEffect(() => setDrawer(false), [path]);
  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    write("ims-theme", next ? "dark" : "light");
  };

  return (
    <div className='flex min-h-dvh'>
      {drawer && (
        <button
          aria-label='Close menu'
          className='fixed inset-0 z-20 bg-black/40 md:hidden'
          onClick={() => setDrawer(false)}
        />
      )}
      <aside
        className={`fixed inset-y-0 z-30 flex shrink-0 flex-col border-r border-line bg-panel md:sticky md:top-0 md:h-dvh md:translate-x-0 ${drawer ? "translate-x-0" : "-translate-x-full"} ${collapsed ? "w-52 md:w-12" : "w-52"}`}>
        <div className='flex h-12 items-center gap-2 border-b border-line px-2.5'>
          {logo ? (
            <img src={logo} alt='' className='size-7 rounded object-contain' />
          ) : (
            <span className='grid size-7 shrink-0 place-items-center rounded bg-accent text-[11px] font-bold text-white'>
              {logoText}
            </span>
          )}
          <span
            className={`truncate font-semibold ${collapsed ? "md:hidden" : ""}`}>
            {org}
          </span>
        </div>
        <nav className='flex-1 overflow-y-auto p-1.5'>
          {NAV.filter(
            ([href]) => href !== "/suppliers" || canManageSuppliers,
          ).map(([href, label, Icon]) => {
            const on = href === "/" ? path === "/" : path.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                title={label}
                className={`flex h-8 items-center gap-2.5 rounded-md px-2 ${on ? "bg-accent-soft font-medium text-accent" : "text-muted hover:bg-hover hover:text-text"}`}>
                <Icon size={15} className='shrink-0' />
                <span className={collapsed ? "md:hidden" : ""}>{label}</span>
              </Link>
            );
          })}
        </nav>
        <button
          className='hidden h-9 items-center gap-2.5 border-t border-line px-4 text-muted md:flex'
          onClick={() => {
            write("ims-nav", collapsed ? "0" : "1");
            setCollapsed(!collapsed);
          }}
          aria-label='Collapse sidebar'>
          <PanelLeft size={15} /> {!collapsed && "Collapse"}
        </button>
      </aside>
      <div className='min-w-0 flex-1'>
        <header className='sticky top-0 z-10 flex h-12 items-center justify-between gap-2 border-b border-line bg-bg px-3 md:px-5'>
          <button
            className='btn md:hidden'
            onClick={() => setDrawer(true)}
            aria-label='Open menu'>
            <Menu size={15} />
          </button>
          <span className='hidden text-muted md:block'>
            {
              NAV.find(
                ([h]) =>
                  (h === "/" ? path === "/" : path.startsWith(h)) &&
                  (h !== "/suppliers" || canManageSuppliers),
              )?.[1]
            }
          </span>
          <div className='flex min-w-0 items-center gap-2'>
            <button
              className='btn'
              onClick={toggleTheme}
              aria-label='Toggle light or dark mode'>
              {dark ? <Sun size={14} /> : <Moon size={14} />}
            </button>
            <Link href='/settings' className='max-w-40 truncate'>
              {user}
            </Link>
            <ActionButton action='logout'>Sign out</ActionButton>
          </div>
        </header>
        {demo && (
          <div className='border-b border-amber-500/40 bg-amber-500/10 px-3 py-1.5 md:px-5'>
            <b>Demonstration data.</b> Anything you record now is deleted with
            it. Remove it in{" "}
            <Link className='link' href='/settings?tab=data'>
              Settings → Data
            </Link>{" "}
            before real use.
          </div>
        )}
        <main className='mx-auto max-w-[1400px] p-3 md:p-5'>{children}</main>
      </div>
    </div>
  );
}
