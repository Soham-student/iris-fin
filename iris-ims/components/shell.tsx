"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Activity,
  Banknote,
  ChevronRight,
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

type Item = readonly [string, string, typeof Users];
const GROUPS: { label: string | null; items: Item[] }[] = [
  { label: null, items: [["/", "Overview", LayoutDashboard]] },
  { label: "Procurement", items: [["/purchases", "Purchases", Receipt], ["/suppliers", "Suppliers", Store]] },
  { label: "Finance", items: [["/ledger", "Financial Ledger", Banknote], ["/reimbursements", "Reimbursements", HandCoins], ["/fund", "Common Fund", PiggyBank], ["/budgets", "Budgets", Wallet]] },
  { label: "Inventory and projects", items: [["/inventory", "Inventory", Boxes], ["/bom", "Bill of Materials", ListTree], ["/projects", "Projects", FolderKanban]] },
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

const crumbOf = (path: string) => {
  const hit = ALL.filter(([h]) => (h === "/" ? path === "/" : path.startsWith(h))).sort((a, b) => b[0].length - a[0].length)[0];
  const rest = hit && hit[0] !== "/" ? path.slice(hit[0].length).split("/").filter(Boolean) : [];
  const tail = rest.at(-1) === "new" ? "New" : rest.at(-1) === "edit" ? "Edit" : rest.length ? "Details" : null;
  return { hit, tail };
};

export function Shell({
  org,
  logoText,
  logo,
  user,
  roles,
  readOnly,
  demo,
  canManageSuppliers,
  children,
}: {
  org: string;
  logoText: string;
  logo: string | null;
  user: string;
  roles: string;
  readOnly: boolean;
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
            <span className='grid size-8 shrink-0 place-items-center rounded bg-white text-[12px] font-bold text-[#0f2540]'>
              {logoText}
            </span>
          )}
          <span className={`min-w-0 leading-tight ${collapsed ? "md:hidden" : ""}`}>
            <span className='block truncate font-semibold text-white'>{org}</span>
            <span className='block truncate text-[11.5px]'>Management System</span>
          </span>
        </div>
        <nav className='flex-1 overflow-y-auto px-2 py-2' aria-label='Main'>
          {GROUPS.map((g) => {
            const items = g.items.filter(([href]) => href !== "/suppliers" || canManageSuppliers);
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
            <Link href='/settings' className='hidden min-w-0 text-right leading-tight sm:block'>
              <span className='block max-w-48 truncate font-medium'>{user}</span>
              <span className='block max-w-48 truncate text-[11.5px] text-muted'>{roles}</span>
            </Link>
            <ActionButton action='logout'>Sign out</ActionButton>
          </div>
        </header>
        {demo && (
          <div className='border-b border-[var(--warn)]/40 bg-[var(--warn-soft)] px-3 py-1.5 md:px-6'>
            <b>Demonstration data.</b> Anything you record now is deleted with
            it. Remove it in{" "}
            <Link className='link' href='/settings?tab=data'>
              Settings → Data
            </Link>{" "}
            before real use.
          </div>
        )}
        <main className='mx-auto max-w-[1440px] p-3 md:p-6'>{children}</main>
      </div>
    </div>
  );
}
