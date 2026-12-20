import Link from "next/link";
import { money, nice } from "@/lib/format";

export function PageHeader({ title, sub, children }: { title: React.ReactNode; sub?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h1 className="display text-[26px] md:text-[30px]">{title}</h1>
        {sub && <p className="mt-1.5 text-muted">{sub}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

export function Panel({ title, actions, children, className = "" }: { title?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`panel mb-6 min-w-0 overflow-clip ${className}`}>
      {(title || actions) && (
        <header className="flex min-h-13 flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2">
          <h2 className="text-[15px] font-semibold">{title}</h2>
          <div className="flex flex-wrap gap-2">{actions}</div>
        </header>
      )}
      {children}
    </section>
  );
}

/** The one figure a page is about, on the club colour, with up to three figures that explain it. */
export function Hero({ label, value, href, action, items }: { label: string; value: string; href: string; action: string; items: { label: string; value: string; note?: string; href: string }[] }) {
  return (
    <section className="flex h-full flex-col justify-between gap-8 rounded-xl bg-hero p-5 text-white md:p-7 [&_:focus-visible]:outline-white">
      <div>
        <h2 className="text-[15px] font-medium">{label}</h2>
        <p className="display mt-2 text-[44px] break-words md:text-[60px]">{value}</p>
        <p className="mt-3">
          <Link href={href} className="font-medium text-white underline decoration-white/50 underline-offset-4 hover:decoration-white">{action}</Link>
        </p>
      </div>
      <ul className="grid gap-x-6 gap-y-4 sm:grid-cols-3">
        {items.map((s) => (
          <li key={s.label} className="border-t border-white/35 pt-3">
            <Link href={s.href} className="block hover:underline hover:underline-offset-4">
              <span className="block text-[13px] text-white/85">{s.label}</span>
              <span className="display block text-[21px]">{s.value}</span>
            </Link>
            {s.note && <span className="mt-0.5 block text-[12.5px] text-white/85">{s.note}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Figures side by side in one strip. Cells grow to fill their row, so no count leaves a hole. */
export function Stats({ items }: { items: { label: string; value: React.ReactNode; href?: string; note?: string; warn?: boolean }[] }) {
  return (
    <div className="panel mb-6 overflow-clip">
      <div className="-mt-px -ml-px flex flex-wrap">
        {items.map((s) => {
          const body = (
            <>
              <div className="text-[13px] text-muted">{s.label}</div>
              <div className={`display mt-1 text-[21px] ${s.warn ? "text-[var(--warn)]" : ""}`}>{s.value}</div>
              {s.note && <div className="mt-1 text-[12.5px] text-muted">{s.note}</div>}
            </>
          );
          const cell = "min-w-36 flex-1 border-t border-l border-line px-4 py-3.5 md:min-w-44";
          return s.href
            ? <Link key={s.label} href={s.href} className={`${cell} transition-colors hover:bg-hover focus-visible:-outline-offset-2`}>{body}</Link>
            : <div key={s.label} className={cell}>{body}</div>;
        })}
      </div>
    </div>
  );
}

const TONE: Record<string, string> = {
  green: "bg-[var(--ok-soft)] text-[var(--ok)]", amber: "bg-[var(--warn-soft)] text-[var(--warn)]", red: "bg-[var(--bad-soft)] text-[var(--bad)]",
  blue: "bg-[var(--info-soft)] text-[var(--info)]", grey: "bg-[var(--idle-soft)] text-muted",
};
const STATUS: Record<string, keyof typeof TONE> = {
  verified: "green", paid: "green", delivered: "green", fully_received: "green", active: "green", completed: "green", ok: "green",
  pending: "amber", partial: "amber", partially_received: "amber", awaiting_approval: "amber", documents_pending: "amber", on_hold: "amber", low: "amber", missing: "amber",
  rejected: "red", cancelled: "red", reversed: "red",
  approved: "blue", ordered: "blue", shipped: "blue", submitted: "blue", under_review: "blue", ready: "blue",
  requested: "grey", unpaid: "grey", inactive: "grey", graduated: "grey", alumni: "grey", archived: "grey", planning: "grey",
};
export function Badge({ value, text }: { value: string; text?: string }) {
  return <span className={`chip ${TONE[STATUS[value] ?? "grey"]}`}>{text ?? nice(value)}</span>;
}

export function Money({ v, strong }: { v: number; strong?: boolean }) {
  return <span className={strong ? "font-semibold" : undefined}>{money(v)}</span>;
}

export type Col<T> = { h: React.ReactNode; cell: (row: T) => React.ReactNode; num?: boolean; hide?: boolean };
export function Table<T>({ cols, rows, empty = "Nothing here yet.", rowKey }: { cols: Col<T>[]; rows: T[]; empty?: React.ReactNode; rowKey?: (row: T) => string }) {
  if (!rows.length) return <div className="mx-auto max-w-md px-4 py-12 text-center text-muted">{empty}</div>;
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
    <div className="flex items-center justify-between gap-2 border-t border-line px-4 py-2.5 text-[13px] text-muted">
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
    <nav className="mb-6 flex gap-6 overflow-x-auto overflow-y-hidden border-b border-line">
      {tabs.map((t) => (
        <Link key={t.id} href={t.href} className={`-mb-px whitespace-nowrap border-b-2 px-0.5 py-2.5 text-[15px] transition-colors ${t.id === current ? "border-accent font-medium text-text" : "border-transparent text-muted hover:text-text"}`}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

export function Details({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-5 p-4 md:grid-cols-3 lg:grid-cols-4">
      {rows.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-[13px] text-muted">{k}</dt>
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
