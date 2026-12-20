import Link from "next/link";
import { ctx } from "@/lib/auth";
import { fmtDateTime, money } from "@/lib/format";
import {
  PageHeader,
  Panel,
  Pager,
  Table,
  Badge,
  qs,
  PAGE_SIZE,
  pageNo,
  type Search,
} from "@/components/ui";
import { TxnDialog } from "@/components/txn-dialog";
import { day, options } from "@/lib/queries";
import { txnOptions } from "@/lib/txn-options";

export default async function Ledger({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  const s = await searchParams;
  const c = await ctx();
  const finance = c.can("finance.view");
  const purchaseRows = finance
    ? `
      select p.id, 'purchase'::text as kind, p.purchase_date::timestamp at time zone 'Asia/Kolkata' as occurred_at,
        p.po_no as reference, 'Purchase'::text as entry_type, p.project_id,
        coalesce(pr.name, 'Not linked to a project or event') as project,
        coalesce(s.name, '—') as party,
        coalesce((select string_agg(i.name, ', ' order by i.name) from ims.purchase_items i where i.purchase_id=p.id), '') as details,
        p.total_paise as amount_paise,
        case when pm.reimbursed_paise > 0 then 'Reimbursed' else 'Not reimbursed' end as reimbursement,
        p.status as record_status
      from ims.purchases p
      join ims.purchase_money pm on pm.purchase_id=p.id
      left join ims.projects pr on pr.id=p.project_id
      left join ims.suppliers s on s.id=p.supplier_id
    `
    : `
      select null::uuid as id, null::text as kind, null::timestamptz as occurred_at,
        null::text as reference, null::text as entry_type, null::uuid as project_id,
        null::text as project, null::text as party, null::text as details,
        null::bigint as amount_paise, null::text as reimbursement, null::text as record_status
      where false
    `;
  const d = await c.db(async (q) => {
    return {
      rows: await q(
        `with records as (
           ${purchaseRows}
           union all
           select t.id, 'transaction'::text as kind, t.occurred_at,
             t.txn_no as reference,
             case when t.type='college_receipt' then 'Reimbursement received'
                  when t.type in ('repayment','fund_restore') then 'Reimbursement payment'
                  else 'Payment' end as entry_type,
             coalesce(t.project_id, po.project_id) as project_id,
             coalesce(pr.name, 'Not linked to a project or event') as project,
             coalesce(t.counterparty, sender.full_name, fund.name, receiver.full_name, '—') as party,
             coalesce(t.description, '') as details,
             t.amount_paise,
             case when t.type in ('college_receipt','repayment','fund_restore') then 'Reimbursed'
                  when t.purchase_id is not null and pm.reimbursed_paise > 0 then 'Reimbursed'
                  when t.purchase_id is not null then 'Not reimbursed'
                  else '—' end as reimbursement,
             case when t.reversed then 'reversed' else t.status end as record_status
           from ims.transactions t
           left join ims.purchases po on po.id=t.purchase_id
           left join ims.purchase_money pm on pm.purchase_id=t.purchase_id
           left join ims.projects pr on pr.id=coalesce(t.project_id, po.project_id)
           left join ims.members sender on sender.id=t.sender_id
           left join ims.members receiver on receiver.id=t.receiver_id
           left join ims.funds fund on fund.id=t.fund_id
         ), filtered as (
           select * from records
           where ($1='' or reference ilike '%'||$1||'%' or project ilike '%'||$1||'%'
                  or party ilike '%'||$1||'%' or details ilike '%'||$1||'%')
             and ($2='' or project_id::text=$2)
             and ($3='' or ($3='reimbursed' and reimbursement='Reimbursed')
                         or ($3='not_reimbursed' and reimbursement='Not reimbursed'))
             and ($4='' or (occurred_at at time zone 'Asia/Kolkata')::date >= $4::date)
             and ($5='' or (occurred_at at time zone 'Asia/Kolkata')::date <= $5::date)
         ), page as (
           select *, count(*) over() as total from filtered
           order by project, occurred_at desc, kind, reference
           limit ${PAGE_SIZE} offset $6
         )
         select * from page order by project, occurred_at desc, kind, reference`,
        [
          s.q ?? "",
          s.project ?? "",
          s.reimb ?? "",
          day(s.from) ?? "",
          day(s.to) ?? "",
          (pageNo(s) - 1) * PAGE_SIZE,
        ],
      ),
      projects: await options.projects(q),
      o: await txnOptions(q, c.me, c.can("finance.manage")),
    };
  });
  const groups: { key: string; name: string; rows: any[]; purchases: number }[] = [];
  for (const r of d.rows as any[]) {
    const key = r.project_id ?? "none";
    let g = groups.find((x) => x.key === key);
    if (!g) groups.push((g = { key, name: r.project, rows: [], purchases: 0 }));
    g.rows.push(r);
    if (r.kind === "purchase" && r.record_status !== "cancelled") g.purchases += Number(r.amount_paise);
  }
  const exportQs = qs(s, {
    page: undefined,
    view: undefined,
    basis: undefined,
  });
  const join = exportQs ? `${exportQs}&` : "?";

  return (
    <>
      <PageHeader
        title='Financial Ledger'
        sub={
          c.can("finance.view")
            ? "Every rupee, in one place"
            : "Transactions you are part of"
        }>
        <a className='btn' href={`/api/export/ledger${join}format=csv`}>
          CSV
        </a>
        <a className='btn' href={`/api/export/ledger${join}format=xlsx`}>
          Excel
        </a>
        {(c.can("self.write") || c.can("finance.manage")) && (
          <TxnDialog o={d.o} className='btn btn-primary' />
        )}
      </PageHeader>
      <Panel>
        <div className='flex flex-wrap items-center gap-2 border-b border-line px-4 py-3'>
          <form method='get' className='flex flex-wrap items-center gap-2'>
            <input
              className='input max-w-60'
              type='search'
              name='q'
              placeholder='Search purchase, payment, project…'
              defaultValue={s.q ?? ""}
            />
            {finance && (
              <>
                <select
                  name='project'
                  defaultValue={s.project ?? ""}
                  className='input !w-auto max-w-48'
                  aria-label='Project or event'>
                  <option value=''>All projects and events</option>
                  {d.projects.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
                <select
                  name='reimb'
                  defaultValue={s.reimb ?? ""}
                  className='input !w-auto'
                  aria-label='Reimbursement status'>
                  <option value=''>Any reimbursement</option>
                  <option value='reimbursed'>Reimbursed</option>
                  <option value='not_reimbursed'>Not reimbursed</option>
                </select>
              </>
            )}
            <input
              type='date'
              name='from'
              aria-label='From date'
              defaultValue={s.from ?? ""}
              className='input !w-auto'
            />
            <input
              type='date'
              name='to'
              aria-label='To date'
              defaultValue={s.to ?? ""}
              className='input !w-auto'
            />
            <button className='btn'>Apply</button>
          </form>
        </div>
      </Panel>
      {groups.length === 0 && (
        <Panel>
          <p className='p-3 text-muted'>No transactions, purchases, or reimbursements match these filters.</p>
        </Panel>
      )}
      {groups.map((g) => (
        <Panel key={g.key} title={g.name}>
          <div className='border-b border-line px-4 py-2 text-[12.5px]'>
            {g.rows.length} record{g.rows.length === 1 ? "" : "s"} · Purchases on this page: <b>{money(g.purchases)}</b>
          </div>
          <Table
            rows={g.rows}
            empty=''
            cols={[
            {
              h: "Record",
              cell: (r: any) => (
                <>
                  <Link
                    className='link whitespace-nowrap'
                    href={
                      r.kind === "purchase"
                        ? `/purchases/${r.id}`
                        : `/ledger/${r.id}`
                    }>
                    {r.reference}
                  </Link>
                  <div className='text-[12.5px] text-muted'>
                    {fmtDateTime(r.occurred_at)}
                  </div>
                </>
              ),
            },
            { h: "Type", cell: (r: any) => r.entry_type },
            { h: "Project / event", cell: (r: any) => r.project },
            { h: "Supplier / party", cell: (r: any) => r.party },
            {
              h: "Details",
              cell: (r: any) => (
                <div className='max-w-64 truncate' title={r.details}>
                  {r.details || "—"}
                </div>
              ),
            },
            { h: "Amount", num: true, cell: (r: any) => money(r.amount_paise) },
            {
              h: "Reimbursement",
              cell: (r: any) =>
                r.reimbursement === "—" ? (
                  "—"
                ) : (
                  <Badge
                    value={r.reimbursement === "Reimbursed" ? "paid" : "unpaid"}
                    text={r.reimbursement}
                    />
                ),
            },
            {
              h: "Status",
              cell: (r: any) => <Badge value={r.record_status} />,
            },
          ]}
        />
        </Panel>
      ))}
      <Panel>
        <Pager search={s} total={d.rows[0]?.total ?? 0} path='/ledger' />
      </Panel>
    </>
  );
}
