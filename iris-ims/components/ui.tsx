import Link from "next/link";
import { money, nice } from "@/lib/format";

export function PageHeader({ title, sub, children }: { title: React.ReactNode; sub?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-2 border-b border-line pb-3">
      <div className="min-w-0">
        <h1 className="text-[19px] font-semibold leading-tight tracking-tight">{title}</h1>
        {sub && <p className="mt-0.5 text-muted">{sub}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

export function Panel({ title, actions, children, className = "" }: { title?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`panel mb-5 min-w-0 ${className}`}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 rounded-t-md border-b border-line bg-panel-head px-3 py-2">
          <h2 className="text-[13px] font-semibold">{title}</h2>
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
          <div className="h-full bg-panel px-3 py-2.5">
            <div className="text-[12px] text-muted">{s.label}</div>
            <div className={`text-[18px] font-semibold leading-snug ${s.warn ? "text-[var(--warn)]" : ""}`}>{s.value}</div>
            {s.note && <div className="text-[11px] text-muted">{s.note}</div>}
          </div>
        );
        return s.href ? <Link key={s.label} href={s.href} className="rounded-xl">{body}</Link> : <div key={s.label}>{body}</div>;
      })}
    </div>
  );
}

const TONE: Record<string, string> = {
  green: "bg-[var(--ok-soft)] text-[var(--ok)]", amber: "bg-[var(--warn-soft)] text-[var(--warn)]", red: "bg-[var(--bad-soft)] text-[var(--bad)]",
  blue: "bg-[var(--info-soft)] text-[var(--info)]", grey: "bg-[var(--idle-soft)] text-muted",
};
const STATUS: Record<string, keyof typeof TONE> = {
  verified: "green", paid: "green", delivered: "green", fully_received: "green", active: "green", completed: "green", ok: "green",
  pending: "amber", partial: "amber", partially_received: "amber", awaiting_approval: "amber", documents_pending: "amber", on_hold: "amber", low: "amber",
  rejected: "red", cancelled: "red", missing: "red", reversed: "red", unpaid: "red",
  approved: "blue", ordered: "blue", shipped: "blue", submitted: "blue", under_review: "blue", ready: "blue",
  requested: "grey", inactive: "grey", graduated: "grey", alumni: "grey", archived: "grey", planning: "grey",
};
export function Badge({ value, text }: { value: string; text?: string }) {
  return <span className={`chip ${TONE[STATUS[value] ?? "grey"]}`}>{text ?? nice(value)}</span>;
}

export function Money({ v, strong }: { v: number; strong?: boolean }) {
  return <span className={strong ? "font-semibold" : undefined}>{money(v)}</span>;
}

export type Col<T> = { h: React.ReactNode; cell: (row: T) => React.ReactNode; num?: boolean; hide?: boolean };
export function Table<T>({ cols, rows, empty = "Nothing here yet.", rowKey }: { cols: Col<T>[]; rows: T[]; empty?: React.ReactNode; rowKey?: (row: T) => string }) {
  if (!rows.length) return <div className="px-3 py-10 text-center text-muted">{empty}</div>;
  const shown = cols.filter((c) => !c.hide);
  return (
    <div className="max-h-[70dvh] overflow-auto">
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
    <div className="flex items-center justify-between gap-2 rounded-b-md border-t border-line bg-panel-head px-3 py-1.5 text-muted">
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
    <nav className="mb-4 flex gap-4 overflow-x-auto overflow-y-hidden border-b border-line">
      {tabs.map((t) => (
        <Link key={t.id} href={t.href} className={`-mb-px whitespace-nowrap border-b-2 px-0.5 py-2 transition-colors ${t.id === current ? "border-accent font-medium text-text" : "border-transparent text-muted hover:text-text"}`}>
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
          <dt className="text-[12px] text-muted">{k}</dt>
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
  created_login: ["ok", "Member added and login created (no email sent). They can sign in with Google right away, or click “Copy setup link” below to share a one-time password setup link."],
  invited: ["ok", "Member added. An email with a link to set their password has been sent."],
  invite_failed: ["warn", "Member added, but the login could not be created automatically."],
  deleted: ["ok", "Member deleted."],
  login_left: ["warn", "Member deleted, but their login could not be removed. Delete it in Supabase → Authentication → Users."],
};
/** One-off message after a redirect, chosen from a fixed list so a crafted address cannot show arbitrary text. */
export function Notice({ search }: { search: Search }) {
  const n = NOTICES[search.notice ?? ""];
  if (!n) return null;
  const tone = n[0] === "ok" ? "border-[var(--ok)]/40 bg-[var(--ok-soft)]" : "border-[var(--warn)]/50 bg-[var(--warn-soft)]";
  return (
    <p role="status" className={`mb-4 rounded-lg border px-4 py-3 ${tone}`}>
      {n[1]}
      {search.notice === "invite_failed" && search.why ? <span className="block text-muted">{search.why.slice(0, 200)} Use “Copy setup link” below to try again.</span> : null}
    </p>
  );
}
