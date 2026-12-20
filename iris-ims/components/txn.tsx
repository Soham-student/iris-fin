import Link from "next/link";
import { Table, Badge, type Search } from "./ui";
import { Preview } from "./attachments";
import { SearchBox } from "./form";
import { money, fmtDateTime, TXN_LABEL, nice } from "@/lib/format";
import { parties, type Txn, type Opt } from "@/lib/queries";

export function TxnTable({
  rows,
  empty = "No transactions match.",
}: {
  rows: Txn[];
  empty?: string;
}) {
  return (
    <Table<Txn>
      rows={rows}
      empty={empty}
      cols={[
        {
          h: "Transaction",
          cell: (t) => (
            <>
              <Link className='link whitespace-nowrap' href={`/ledger/${t.id}`}>
                {t.txn_no}
              </Link>
              <div className='whitespace-nowrap text-[12.5px] text-muted'>
                {fmtDateTime(t.occurred_at)}
              </div>
            </>
          ),
        },
        {
          h: "Type",
          cell: (t) => (
            <>
              {TXN_LABEL[t.type]}
              {t.reverses_id && <span className='text-muted'> (reversal)</span>}
            </>
          ),
        },
        { h: "From → To", cell: (t) => parties(t).join(" → ") },
        {
          h: "Amount",
          num: true,
          cell: (t) => (
            <span
              className={
                t.reversed || t.reverses_id || t.status === "rejected"
                  ? "text-muted line-through"
                  : "font-medium"
              }>
              {money(t.amount_paise)}
            </span>
          ),
        },
        {
          h: "Purchase / project",
          cell: (t) => (
            <>
              {t.purchase_id ? (
                <Link className='link' href={`/purchases/${t.purchase_id}`}>
                  {t.po_no}
                </Link>
              ) : (
                "—"
              )}
              <div className='text-[12.5px] text-muted'>{t.project}</div>
            </>
          ),
        },
        {
          h: "Description",
          cell: (t) => (
            <div className='max-w-56 truncate' title={t.description ?? ""}>
              {t.description ?? "—"}
            </div>
          ),
        },
        {
          h: "Method",
          cell: (t) => (
            <>
              {t.method ?? "—"}
              <div className='text-[12.5px] text-muted'>{t.reference_no}</div>
            </>
          ),
        },
        {
          h: "Verification",
          cell: (t) => <Badge value={t.reversed ? "reversed" : t.status} />,
        },
        {
          h: "Payment proof",
          cell: (t) =>
            t.proofs.length ? (
              <span className='flex gap-1.5'>
                {t.proofs.map((p, i) => (
                  <Preview key={p.id} a={p} label={`File ${i + 1}`} />
                ))}
              </span>
            ) : (
              <span className='whitespace-nowrap text-[12.5px] text-muted'>
                No payment proof attached
              </span>
            ),
        },
      ]}
    />
  );
}

export function TxnFilters({
  search,
  members,
  projects,
  keep = {},
}: {
  search: Search;
  members?: Opt[];
  projects: Opt[];
  keep?: Record<string, string>;
}) {
  const select = (name: string, label: string, opts: Opt[]) => (
    <select
      name={name}
      aria-label={label}
      defaultValue={search[name] ?? ""}
      className='input !w-auto max-w-44'>
      <option value=''>{label}</option>
      {opts.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
  return (
    <div className='flex flex-wrap items-center gap-2 border-b border-line px-4 py-3'>
      <SearchBox placeholder='Search ID, reference, name…' />
      <form method='get' className='flex flex-wrap items-center gap-2'>
        {Object.entries({ ...keep, ...(search.q ? { q: search.q } : {}) }).map(
          ([k, v]) => (
            <input key={k} type='hidden' name={k} value={v} />
          ),
        )}
        {select("type", "All types", Object.entries(TXN_LABEL))}
        {members && select("member", "All members", members)}
        {select("project", "All projects", projects)}
        {select(
          "status",
          "Any verification",
          ["pending", "verified", "rejected"].map((v) => [v, nice(v)]),
        )}
        {select("reimb", "Any reimbursement", [
          ["reimbursed", "Reimbursed"],
          ["not_reimbursed", "Not reimbursed"],
        ])}
        <input
          type='date'
          name='from'
          aria-label='From date'
          defaultValue={search.from}
          className='input !w-auto'
        />
        <input
          type='date'
          name='to'
          aria-label='To date'
          defaultValue={search.to}
          className='input !w-auto'
        />
        {select("sort", "Newest first", [
          ["date_asc", "Oldest first"],
          ["amount_desc", "Largest first"],
          ["amount_asc", "Smallest first"],
        ])}
        <button className='btn'>Apply</button>
      </form>
    </div>
  );
}
