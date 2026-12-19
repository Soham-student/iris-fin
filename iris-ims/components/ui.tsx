import Link from "next/link";
import { money, nice } from "@/lib/format";

export function PageHeader({ title, sub, children }: { title: React.ReactNode; sub?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-[22px] leading-tight font-semibold tracking-tight">{title}</h1>
        {sub && <div className="mt-1 text-muted">{sub}</div>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

export function Panel({ title, actions, children, className = "" }: { title?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`panel mb-5 min-w-0 ${className}`}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h2 className="text-[15px] font-semibold">{title}</h2>
          <div className="flex flex-wrap gap-1.5">{actions}</div>
        </header>
      )}
      {children}
    </section>
  );
}

export function Stats({ items }: { items: { label: string; value: React.ReactNode; href?: string; note?: string; warn?: boolean }[] }) {
  const cols = items.length === 3 ? "md:grid-cols-3" : items.length % 4 === 0 ? "lg:grid-cols-4" : "md:grid-cols-3 xl:grid-cols-5";
  return (
    <div className={`mb-5 grid grid-cols-2 gap-3 ${cols}`}>
      {items.map((s) => {
        const body = (
          <div className={`panel h-full px-4 py-3 ${s.href ? "transition-colors hover:border-accent" : ""}`}>
            <div className="text-[12.5px] text-muted">{s.label}</div>
            <div className={`mt-0.5 text-[20px] font-semibold tracking-tight ${s.warn ? "text-amber-600 dark:text-amber-400" : ""}`}>{s.value}</div>
            {s.note && <div className="text-[12px] text-muted">{s.note}</div>}
          </div>
        );
        return s.href ? <Link key={s.label} href={s.href} className="rounded-xl">{body}</Link> : <div key={s.label}>{body}</div>;
      })}
    </div>
  );
}

const TONE: Record<string, string> = {
  green: "bg-emerald-500/12 text-emerald-800 dark:text-emerald-300", amber: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  red: "bg-red-500/12 text-red-700 dark:text-red-300", blue: "bg-sky-500/12 text-sky-800 dark:text-sky-300",
  grey: "bg-zinc-500/12 text-zinc-700 dark:text-zinc-300", purple: "bg-violet-500/12 text-violet-800 dark:text-violet-300",
};
const STATUS: Record<string, keyof typeof TONE> = {
  verified: "green", paid: "green", delivered: "green", fully_received: "green", active: "green", completed: "green", ok: "green",
  pending: "amber", partial: "amber", partially_received: "amber", awaiting_approval: "amber", documents_pending: "amber", on_hold: "amber", low: "amber",
  rejected: "red", cancelled: "red", missing: "red", reversed: "red", unpaid: "red",
  approved: "blue", ordered: "blue", shipped: "blue", submitted: "blue", under_review: "blue", ready: "blue",
  requested: "grey", inactive: "grey", graduated: "grey", alumni: "grey", archived: "grey", planning: "grey",
};
export function Badge({ value, text }: { value: string; text?: string }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[12px] font-medium whitespace-nowrap ${TONE[STATUS[value] ?? "purple"]}`}>{text ?? nice(value)}</span>
  );
}

export function Money({ v, strong }: { v: number; strong?: boolean }) {
  return <span className={strong ? "font-semibold" : undefined}>{money(v)}</span>;
}

export type Col<T> = { h: React.ReactNode; cell: (row: T) => React.ReactNode; num?: boolean; hide?: boolean };
export function Table<T>({ cols, rows, empty = "Nothing here yet.", rowKey }: { cols: Col<T>[]; rows: T[]; empty?: React.ReactNode; rowKey?: (row: T) => string }) {
  if (!rows.length) return <div className="mx-auto max-w-md px-4 py-10 text-center text-muted">{empty}</div>;
  const shown = cols.filter((c) => !c.hide);
  return (
    <div className="overflow-x-auto">
      <table className="tbl">
        <thead><tr>{shown.map((c, i) => <th key={i} className={c.num ? "num" : ""}>{c.h}</th>)}</tr></thead>
        <tbody>
          {rows.map((r: any, i) => (
            <tr key={rowKey?.(r) ?? r.id ?? i}>{shown.map((c, j) => <td key={j} data-label={typeof c.h === "string" ? c.h : undefined} className={c.num ? "num" : ""}>{c.cell(r)}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const PAGE_SIZE = 25;
export type Search = Record<string, string | undefined>;
export const pageNo = (s: Search) => Math.max(1, Number(s.page) || 1);
export const qs = (s: Search, extra: Search = {}) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...s, ...extra })) if (v) p.set(k, v);
  return p.size ? `?${p}` : "";
};

export function Pager({ search, total, path }: { search: Search; total: number; path: string }) {
  const page = pageNo(search), pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  return (
    <div className="flex items-center justify-between gap-2 border-t border-line px-4 py-2.5 text-muted">
      <span>{total.toLocaleString("en-IN")} record{total === 1 ? "" : "s"}</span>
      <span className="flex items-center gap-2">
        {page > 1 && <Link className="btn btn-sm" href={path + qs(search, { page: String(page - 1) })}>Previous</Link>}
        Page {page} of {pages}
        {page < pages && <Link className="btn btn-sm" href={path + qs(search, { page: String(page + 1) })}>Next</Link>}
      </span>
    </div>
  );
}

export function Tabs({ tabs, current }: { tabs: { id: string; label: string; href: string }[]; current: string }) {
  return (
    <nav className="mb-4 flex gap-5 overflow-x-auto overflow-y-hidden border-b border-line">
      {tabs.map((t) => (
        <Link key={t.id} href={t.href} className={`-mb-px whitespace-nowrap border-b-2 px-0.5 py-2 ${t.id === current ? "border-accent font-medium" : "border-transparent text-muted hover:text-text"}`} aria-current={t.id === current ? "page" : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

export function Details({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-5 gap-y-4 p-4 md:grid-cols-3 lg:grid-cols-4">
      {rows.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-[12.5px] text-muted">{k}</dt>
          <dd className="break-words">{v || v === 0 ? v : "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

export function NoAccess({ title }: { title: string }) {
  return <><PageHeader title={title} /><Panel><p className="p-5 text-muted">Your role does not include this page. Ask an administrator if you need it.</p></Panel></>;
}

const NOTICES: Record<string, [string, string]> = {
  requested: ["ok", "Request submitted. Finance will check your payment, and you can follow its progress here."],
  invited: ["ok", "Member added. An email with a link to set their password has been sent."],
  invite_failed: ["warn", "Member added, but the set-password email could not be sent."],
  deleted: ["ok", "Member deleted."],
  login_left: ["warn", "Member deleted, but their login could not be removed. Delete it in Supabase → Authentication → Users."],
};
/** One-off message after a redirect, chosen from a fixed list so a crafted address cannot show arbitrary text. */
export function Notice({ search }: { search: Search }) {
  const n = NOTICES[search.notice ?? ""];
  if (!n) return null;
  const tone = n[0] === "ok" ? "border-emerald-500/40 bg-emerald-500/10" : "border-amber-500/50 bg-amber-500/10";
  return (
    <p role="status" className={`mb-4 rounded-lg border px-4 py-3 ${tone}`}>
      {n[1]}
      {search.notice === "invite_failed" && search.why ? <span className="block text-muted">{search.why.slice(0, 200)} Use “Send set-password email” below to try again.</span> : null}
    </p>
  );
}
