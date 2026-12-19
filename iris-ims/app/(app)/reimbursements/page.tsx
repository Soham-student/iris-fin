import Link from "next/link";
import { ctx } from "@/lib/auth";
import {
  PageHeader,
  Panel,
  Table,
  Badge,
  Stats,
  Pager,
  pageNo,
  PAGE_SIZE,
  type Search,
} from "@/components/ui";
import { FormDialog } from "@/components/form";
import { money, fmtDate } from "@/lib/format";

export default async function Reimbursements({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  const s = await searchParams;
  const c = await ctx();
  const finance = c.can("finance.manage");
  const d = await c.db(async (q) => ({
    dash: (await q("select ims.dashboard() as d"))[0].d,
    rows: await q(
      `select c.*, s.claimed, s.received, s.held, count(*) over() as total,
         (select string_agg(p.po_no, ', ' order by p.po_no) from ims.claim_purchases cp join ims.purchases p on p.id=cp.purchase_id where cp.claim_id=c.id) as purchases
       from ims.claims c cross join lateral ims.claim_stats(c.id) s order by c.created_at desc, c.claim_no desc limit ${PAGE_SIZE} offset $1`,
      [(pageNo(s) - 1) * PAGE_SIZE],
    ),
    open: finance
      ? await q(
          `select p.id, p.po_no, p.purchase_date, greatest(p.total_paise - m.claimed_paise,0) as unclaimed, greatest(p.total_paise - m.paid_paise,0) as unassigned, m.has_invoice
       from ims.purchases p join ims.purchase_money m on m.purchase_id=p.id
       where p.status<>'cancelled' order by p.purchase_date desc, p.po_no limit 200`,
        )
      : [],
  }));
  const x = d.dash;

  return (
    <>
      <PageHeader
        title='Reimbursements'
        sub='Claims to the college, and where the money goes next'>
        {finance && (
          <FormDialog
            label='New claim'
            className='btn btn-primary'
            title='New reimbursement claim'
            action='saveClaim'
            submit='Create claim'
            wide>
            <p className='text-muted'>
              Tick the purchases to include, and leave the amount blank to
              claim what is left of each. A purchase does not need a payment
              recorded first. Members can only be repaid once their payments
              are recorded and verified.
            </p>
            {d.open.length ? (
              d.open.map((p: any) => (
                <label
                  key={p.id}
                  className={`grid grid-cols-[auto_1fr_9rem] items-center gap-2 ${p.unclaimed <= 0 ? "opacity-60" : ""}`}>
                  <input
                    type='checkbox'
                    name='po'
                    value={p.id}
                    disabled={p.unclaimed <= 0}
                    aria-label={`Select purchase ${p.po_no}`}
                  />
                  <span>
                    {p.po_no} · {fmtDate(p.purchase_date)} ·{" "}
                    {money(p.unclaimed)} available to claim{" "}
                    {p.unclaimed <= 0 && (
                      <span className='text-muted'>· fully claimed</span>
                    )}{" "}
                    {p.unassigned > 0 && (
                      <span className='text-[var(--warn)]'>
                        · {money(p.unassigned)} not yet assigned to anyone
                      </span>
                    )}{" "}
                    {!p.has_invoice && (
                      <span className='text-[var(--bad)]'>· no invoice</span>
                    )}
                  </span>
                  <input
                    className='input'
                    name={`claimed_${p.id}`}
                    inputMode='decimal'
                    placeholder='Full amount'
                    disabled={p.unclaimed <= 0}
                  />
                </label>
              ))
            ) : (
              <p>No purchases are available. Create a purchase first.</p>
            )}
            <label className='field'>
              <span>Remarks</span>
              <input className='input' name='remarks' />
            </label>
          </FormDialog>
        )}
      </PageHeader>
      <Stats
        items={[
          {
            label: "College owes IRIS (submitted claims)",
            value: money(x.college_pending),
          },
          {
            label: "Not yet claimed",
            value: money(x.unclaimed),
            warn: x.unclaimed > 0,
          },
          { label: "IRIS owes members", value: money(x.owed_members) },
          { label: "To be returned to fund", value: money(x.owed_fund) },
          {
            label: "Received, awaiting distribution",
            value: money(x.college_held),
            warn: x.college_held > 0,
          },
        ]}
      />
      <Panel>
        <Table
          rows={d.rows}
          empty='No claims yet.'
          cols={[
            {
              h: "Claim",
              cell: (r: any) => (
                <Link
                  className='link whitespace-nowrap'
                  href={`/reimbursements/${r.id}`}>
                  {r.claim_no}
                </Link>
              ),
            },
            { h: "Purchases", cell: (r: any) => r.purchases },
            { h: "Stage", cell: (r: any) => <Badge value={r.stage} /> },
            { h: "Claimed", num: true, cell: (r: any) => money(r.claimed) },
            {
              h: "Approved",
              num: true,
              cell: (r: any) =>
                r.approved_paise === null ? "—" : money(r.approved_paise),
            },
            { h: "Received", num: true, cell: (r: any) => money(r.received) },
            {
              h: "Pending",
              num: true,
              cell: (r: any) =>
                r.stage === "rejected"
                  ? "—"
                  : money((r.approved_paise ?? r.claimed) - r.received),
            },
            { h: "To distribute", num: true, cell: (r: any) => money(r.held) },
            { h: "Submitted", cell: (r: any) => fmtDate(r.submitted_on) },
            { h: "College ref.", cell: (r: any) => r.college_ref ?? "—" },
          ]}
        />
        <Pager
          search={s}
          total={d.rows[0]?.total ?? 0}
          path='/reimbursements'
        />
      </Panel>
    </>
  );
}
