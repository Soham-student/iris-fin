import Link from "next/link";
import { ctx } from "@/lib/auth";
import {
  PageHeader,
  Panel,
  Table,
  Badge,
  Pager,
  pageNo,
  PAGE_SIZE,
  type Search,
} from "@/components/ui";
import { SearchBox } from "@/components/form";
import { money, fmtDate, nice } from "@/lib/format";
import { options } from "@/lib/queries";
import { seesAllPurchases } from "@/lib/access";
import { invoiceStatus, reimbStatus } from "@/lib/status";

const STATUSES = [
  "requested",
  "awaiting_approval",
  "approved",
  "ordered",
  "shipped",
  "partially_received",
  "delivered",
  "cancelled",
];

export default async function Purchases({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  const s = await searchParams;
  const c = await ctx();
  const all = seesAllPurchases(c.can);
  const d = await c.db(async (q) => ({
    rows: await q(
      `with page as (
         select p.id, count(*) over() as total
         from ims.purchases p left join ims.suppliers s on s.id=p.supplier_id
         where ($1='' or p.po_no ilike '%'||$1||'%' or p.invoice_no ilike '%'||$1||'%' or s.name ilike '%'||$1||'%'
                or exists (select 1 from ims.purchase_items i where i.purchase_id=p.id and i.name ilike '%'||$1||'%'))
           and ($2='' or p.status=$2 or ($2='open' and p.status not in ('delivered','cancelled')))
           and ($3='' or p.project_id::text=$3) and ($4='' or p.supplier_id::text=$4)
           and ($5<>'missing' or (not p.invoice_not_required and p.status<>'cancelled' and exists (select 1 from ims.purchase_money m
                where m.purchase_id=p.id and not m.has_invoice and (m.paid_paise>0 or p.status in ('ordered','shipped','partially_received','delivered')))))
         order by p.purchase_date desc, length(p.po_no) desc, p.po_no desc limit ${PAGE_SIZE} offset $6)
       select p.id, p.po_no, p.purchase_date, p.status, p.total_paise, p.invoice_not_required, p.expected_date, p.delivered_date, s.name as supplier, pr.name as project,
         (select string_agg(name, ', ') from ims.purchase_items i where i.purchase_id=p.id) as items, m.*, page.total
       from page join ims.purchases p on p.id=page.id join ims.purchase_money m on m.purchase_id=p.id
       left join ims.suppliers s on s.id=p.supplier_id left join ims.projects pr on pr.id=p.project_id
       order by p.purchase_date desc, length(p.po_no) desc, p.po_no desc`,
      [
        s.q ?? "",
        s.status ?? "",
        s.project ?? "",
        s.supplier ?? "",
        s.invoice ?? "",
        (pageNo(s) - 1) * PAGE_SIZE,
      ],
    ),
    projects: await options.projects(q),
    suppliers: await options.suppliers(q),
  }));
  const select = (name: string, label: string, opts: [string, string][]) => (
    <select
      name={name}
      defaultValue={s[name] ?? ""}
      className='input !w-auto max-w-44'
      aria-label={label}>
      <option value=''>{label}</option>
      {opts.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );

  return (
    <>
      <PageHeader
        title={all ? "Purchases" : "My purchases"}
        sub={all ? "Requests, orders, payments and deliveries" : "Purchases you requested, ordered or paid for"}>
        <a className='btn' href='/api/export/purchases?format=xlsx'>
          Export
        </a>
        {c.canRequest() && (
          <Link className='btn btn-primary' href='/purchases/new'>
            New purchase
          </Link>
        )}
      </PageHeader>
      <Panel>
        <div className='flex flex-wrap gap-2 border-b border-line px-4 py-3'>
          <SearchBox placeholder='Search ID, invoice, supplier, item' />
          <form method='get' className='flex flex-wrap gap-2'>
            {s.q && <input type='hidden' name='q' value={s.q} />}
            {select("status", "Any status", [
              ["open", "All open"],
              ...STATUSES.map((v): [string, string] => [v, nice(v)]),
            ])}
            {select("project", "All projects", d.projects)}
            {select("supplier", "All suppliers", d.suppliers)}
            {select("invoice", "Any invoice", [["missing", "Invoice missing"]])}
            <button className='btn'>Apply</button>
          </form>
        </div>
        <Table
          rows={d.rows}
          empty={all || s.q || s.status || s.project || s.supplier || s.invoice ? "No purchases match." : "You have no purchases yet."}
          cols={[
            {
              h: "ID",
              cell: (r: any) => (
                <>
                  <Link
                    className='link whitespace-nowrap'
                    href={`/purchases/${r.id}`}>
                    {r.po_no}
                  </Link>
                  <div className='text-[12.5px] text-muted'>
                    {fmtDate(r.purchase_date)}
                  </div>
                </>
              ),
            },
            {
              h: "Supplier",
              cell: (r: any) => (
                <>
                  {r.supplier ?? "—"}
                  <div className='text-[12.5px] text-muted'>{r.project}</div>
                </>
              ),
            },
            {
              h: "Items",
              cell: (r: any) => (
                <div className='max-w-60 truncate' title={r.items}>
                  {r.items}
                </div>
              ),
            },
            { h: "Total", num: true, cell: (r: any) => money(r.total_paise) },
            {
              h: "Delivery",
              cell: (r: any) => (
                <>
                  <Badge value={r.status} />
                  <div className='text-[12.5px] text-muted'>
                    {r.delivered_date
                      ? fmtDate(r.delivered_date)
                      : r.expected_date
                        ? `Due ${fmtDate(r.expected_date)}`
                        : ""}
                  </div>
                </>
              ),
            },
            {
              h: "Invoice",
              cell: (r: any) => (
                <Badge value={invoiceStatus(r)[0]} text={invoiceStatus(r)[1]} />
              ),
            },
            {
              h: "Reimbursement",
              cell: (r: any) => (
                <Badge value={reimbStatus(r)[0]} text={reimbStatus(r)[1]} />
              ),
            },
          ]}
        />
        <Pager search={s} total={d.rows[0]?.total ?? 0} path='/purchases' />
      </Panel>
    </>
  );
}
