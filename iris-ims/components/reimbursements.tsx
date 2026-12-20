import Link from "next/link";
import { Badge, Table } from "./ui";
import { money, fmtDate } from "@/lib/format";
import { REIMB_STEPS, reimbStage } from "@/lib/status";
import type { Reimbursement } from "@/lib/queries";

/** People's payments and how far along each one is. With `people`, the finance view: everyone's, with a review link. */
export function ReimbursementTable({ rows, people, canReview, empty }: { rows: Reimbursement[]; people?: boolean; canReview?: boolean; empty: React.ReactNode }) {
  return (
    <Table<Reimbursement>
      rows={rows}
      rowKey={(r) => r.id + r.member_id}
      empty={empty}
      cols={[
        { h: "Request", cell: (r) => <><Link className="link font-medium" href={`/purchases/${r.id}`}>{r.items ?? r.po_no}</Link><div className="sub">{r.po_no} · {fmtDate(r.purchase_date)}</div></> },
        { h: "Paid by", hide: !people, cell: (r) => <Link className="link" href={`/members/${r.member_id}`}>{r.member}</Link> },
        { h: "Project", cell: (r) => r.project ?? "—" },
        { h: "Status", cell: (r) => {
          const s = reimbStage(r);
          return <><Badge value={s.tone} text={s.text} />{s.tone === "rejected" && r.reject_reason && <div className="sub max-w-56">{r.reject_reason}</div>}</>;
        } },
        { h: "Paid", num: true, cell: (r) => money(r.paid) },
        { h: "Paid back", num: true, cell: (r) => money(r.returned) },
        { h: "Still owed", num: true, cell: (r) => <b>{money(r.due)}</b> },
        { h: "", hide: !canReview, cell: (r) => r.pending && <Link className="btn btn-sm" href={`/ledger/${r.review_id}`}>Check payment</Link> },
      ]}
    />
  );
}

/** The route one request takes, with the step it has reached. */
export function ReimbursementSteps({ r }: { r: Reimbursement }) {
  const s = reimbStage(r);
  if (!s.step) return (
    <p className="p-4"><Badge value={s.tone} text={s.text} />{r.reject_reason && <span className="ml-2">{r.reject_reason}</span>}</p>
  );
  return (
    <div className="p-4">
      <ol className="steps">
        {REIMB_STEPS.map((label, i) => (
          <li key={label} className={i < s.step ? "done" : ""} aria-current={i === s.step - 1 ? "step" : undefined}>{label}</li>
        ))}
      </ol>
      <p className="mt-3 text-muted">
        <b className="text-text">{s.text}.</b> {r.member} paid {money(r.paid)}{r.returned > 0 && <>, {money(r.returned)} paid back</>}{r.due > 0 && <>, {money(r.due)} still owed</>}.
      </p>
    </div>
  );
}
