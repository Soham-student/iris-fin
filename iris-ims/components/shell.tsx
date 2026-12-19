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
import { seesAllPurchases } from "@/lib/access";

type Item = [href: string, label: string, icon: typeof Users];
/** Only what the person can use. This is tidiness, not protection: the pages and the database check access themselves. */
function navFor(can: (p: string) => boolean, active: boolean): [string, Item[]][] {
  const finance = can("finance.view");
  const buys = seesAllPurchases(can);
  if (!active)
    return [["", [["/", "Overview", LayoutDashboard], ["/ledger", "My payments", Banknote], ["/settings", "Settings", Settings]]]];
  const items = (...list: (Item | false)[]) => list.filter((x): x is Item => !!x);
  return [
    ["", items(["/", "Overview", LayoutDashboard])],
    [
      finance ? "Money" : "My money",
      items(
        ["/reimbursements", finance ? "Reimbursements" : "My reimbursements", HandCoins],
        ["/purchases", buys ? "Purchases" : "My purchases", Receipt],
        ["/ledger", finance ? "Financial ledger" : "My payments", Banknote],
        ["/fund", "Common fund", PiggyBank],
        (finance || can("projects.manage")) && ["/budgets", "Budgets", Wallet],
      ),
    ],
    [
      "Club",
      items(
        ["/projects", "Projects", FolderKanban],
        ["/bom", "Bill of materials", ListTree],
        ["/inventory", "Inventory", Boxes],
        ["/documents", "Documents", FileText],
      ),
    ],
    [
      "Manage",
      items(
        (finance || can("members.manage")) && ["/members", "Members", Users],
        can("purchases.manage") && ["/suppliers", "Suppliers", Store],
        can("audit.view") && ["/activity", "Logs", Activity],
        ["/settings", "Settings", Settings],
      ),
    ],
  ];
}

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
  role,
  perms,
  active,
  children,
}: {
  org: string;
  logoText: string;
  logo: string | null;
  user: string;
  demo: boolean;
  role: string;
  perms: string[];
  active: boolean;
  children: React.ReactNode;
}) {
  const path = usePathname();
  const nav = navFor((p) => perms.includes("*") || perms.includes(p), active);
  const here = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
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
        className={`fixed inset-y-0 z-30 flex shrink-0 flex-col border-r border-line bg-panel md:sticky md:top-0 md:h-dvh md:translate-x-0 ${drawer ? "translate-x-0" : "-translate-x-full"} ${collapsed ? "w-60 md:w-14" : "w-60"}`}>
        <div className='flex h-14 items-center gap-2.5 px-3'>
          {logo ? (
            <img src={logo} alt='' className='size-8 rounded-lg object-contain' />
          ) : (
            <span className='grid size-8 shrink-0 place-items-center rounded-lg bg-accent text-[12px] font-bold text-on-accent'>
              {logoText}
            </span>
          )}
          <span
            className={`min-w-0 ${collapsed ? "md:hidden" : ""}`}>
            <span className='block truncate leading-tight font-semibold'>{org}</span>
            <span className='block truncate text-[12px] text-muted'>{role}</span>
          </span>
        </div>
        <nav aria-label='Main' className='flex-1 overflow-y-auto px-2 pb-3'>
          {nav.map(([group, items]) => (
            <div key={group} className='mt-3'>
              {group && (
                <div className={`px-2.5 pb-1 text-[12px] font-medium text-muted ${collapsed ? "md:hidden" : ""}`}>
                  {group}
                </div>
              )}
              {items.map(([href, label, Icon]) => (
                <Link
                  key={href}
                  href={href}
                  title={label}
                  aria-current={here(href) ? "page" : undefined}
                  className={`flex h-9 items-center gap-3 rounded-lg px-2.5 ${here(href) ? "bg-accent-soft font-medium text-accent" : "text-muted hover:bg-hover hover:text-text"}`}>
                  <Icon size={17} className='shrink-0' />
                  <span className={collapsed ? "md:hidden" : ""}>{label}</span>
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <button
          className='hidden h-10 cursor-pointer items-center gap-3 border-t border-line px-4.5 text-muted hover:text-text md:flex'
          onClick={() => {
            write("ims-nav", collapsed ? "0" : "1");
            setCollapsed(!collapsed);
          }}
          aria-expanded={!collapsed}
          aria-label='Collapse sidebar'>
          <PanelLeft size={17} /> {!collapsed && "Collapse"}
        </button>
      </aside>
      <div className='min-w-0 flex-1'>
        <header className='sticky top-0 z-10 flex h-14 items-center justify-between gap-2 border-b border-line bg-bg px-4 md:px-6'>
          <button
            className='btn md:hidden'
            onClick={() => setDrawer(true)}
            aria-label='Open menu'>
            <Menu size={15} />
          </button>
          <span className='hidden text-muted md:block'>
            {nav.flatMap(([, items]) => items).find(([h]) => here(h))?.[1]}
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
          <div className='border-b border-amber-500/40 bg-amber-500/10 px-4 py-2 md:px-6'>
            <b>Demonstration data.</b> Anything you record now is deleted with
            it.{" "}
            {(perms.includes("*") || perms.includes("settings.manage")) && (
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
          <div className='border-b border-amber-500/40 bg-amber-500/10 px-4 py-2 md:px-6'>
            <b>Your membership is not active.</b> You can still see your own past payments. Ask an administrator to
            change this.
          </div>
        )}
        <main className='mx-auto max-w-[1320px] p-4 md:p-6'>{children}</main>
      </div>
    </div>
  );
}
