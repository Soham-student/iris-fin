import Link from "next/link";
import { ctx } from "@/lib/auth";
import { PageHeader, Panel, Stats, Table, Badge } from "@/components/ui";
import { Bars } from "@/components/charts";
import { TxnDialog } from "@/components/txn-dialog";
import { money, fmtDateTime, TXN_LABEL } from "@/lib/format";
import { TXN_SELECT, parties, reimbursements, type Txn } from "@/lib/queries";
import { ReimbursementTable } from "@/components/reimbursements";
import { txnOptions } from "@/lib/txn-options";

export default async function Overview() {
  const c = await ctx();
  if (!c.can("finance.view")) return <MyOverview />;
  const { d, recent, o } = await c.db(async (q) => ({
    d: (await q("select ims.dashboard() as d"))[0].d,
    recent: await q<Txn>(`${TXN_SELECT} order by t.occurred_at desc limit 8`),
    o: await txnOptions(q, c.me, c.can("finance.manage")),
  }));
  const r = d.reimbursement;
  const pct = (v: number) =>
    r.claimed ? Math.round((v / r.claimed) * 100) : 0;

  return (
    <>
      <PageHeader title='Overview' sub='Calculated live from club records'>
        {(c.can("self.write") || c.can("finance.manage")) && (
          <>
            <Link className='btn btn-primary' href='/reimbursements/new'>
              Request reimbursement
            </Link>
            <Link className='btn' href='/purchases/new'>
              Add purchase
            </Link>
          </>
        )}
        <TxnDialog
          o={o}
          label='Record payment'
          title='Record payment'
          types={[
            "advance",
            "member_transfer",
            "fund_deposit",
            "fund_purchase",
            "repayment",
          ]}
        />
        {c.can("inventory.manage") && (
          <Link className='btn' href='/inventory?add=1'>
            Add component
          </Link>
        )}
        <TxnDialog
          o={o}
          label='Record reimbursement'
          title='Record college reimbursement'
          types={["college_receipt"]}
        />
      </PageHeader>
      <Stats
        items={[
          {
            label: "Total expenditure",
            value: money(d.expenditure),
            href: "/purchases",
          },
          {
            label: "Personal advances",
            value: money(d.advances),
            href: "/members",
          },
          {
            label: "Received from college",
            value: money(d.college_received),
            href: "/reimbursements?tab=claims",
            note: d.college_held
              ? `${money(d.college_held)} not yet distributed`
              : undefined,
          },
          {
            label: "Pending from college",
            value: money(d.college_pending),
            href: "/reimbursements?tab=claims",
            note: `${money(d.unclaimed)} not yet claimed`,
          },
          {
            label: "Owed to members",
            value: money(d.owed_members),
            href: "/reimbursements?view=open",
            note: d.owed_fund
              ? `${money(d.owed_fund)} due back to fund`
              : undefined,
          },
          {
            label: "Common fund balance",
            value: money(d.fund_balance),
            href: "/fund",
          },
          {
            label: "Payments to check",
            value: d.pending_txns,
            href: "/reimbursements?view=check",
            warn: d.pending_txns > 0,
          },
          {
            label: "Pending purchase orders",
            value: d.pending_pos,
            href: "/purchases?status=open",
          },
          {
            label: "Missing invoices",
            value: d.missing_invoices,
            href: "/purchases?invoice=missing",
            warn: d.missing_invoices > 0,
          },
          {
            label: "Low-stock components",
            value: d.low_stock,
            href: "/inventory?low=1",
            warn: d.low_stock > 0,
          },
        ]}
      />
      <div className='grid gap-x-5 lg:grid-cols-2'>
        <Panel title='Monthly expenditure'>
          <Bars data={d.monthly} />
        </Panel>
        <Panel title='Member contributions'>
          <Bars data={d.by_member} horizontal />
        </Panel>
        <Panel title='Project expenditure'>
          <Bars data={d.by_project} horizontal />
        </Panel>
        <Panel title='Reimbursement progress'>
          <div className='flex flex-col gap-3 p-4'>
            {(
              [
                ["Approved", r.approved],
                ["Received", r.received],
                ["Distributed", r.distributed],
              ] as const
            ).map(([name, v]) => (
              <div key={name}>
                <div className='mb-1 flex justify-between'>
                  <span>{name}</span>
                  <span className='text-muted'>
                    {money(v)} of {money(r.claimed)} claimed
                  </span>
                </div>
                <div className='h-2 overflow-hidden rounded-sm bg-hover'>
                  <div
                    className='h-full bg-accent'
                    style={{ width: `${pct(v)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </Panel>
      </div>
      <div className='grid gap-x-5 xl:grid-cols-2'>
        <Panel
          className='xl:col-span-2'
          title='Recent transactions'
          actions={
            <Link className='link' href='/ledger'>
              Open ledger
            </Link>
          }>
          <Table<Txn>
            rows={recent}
            empty='No transactions yet.'
            cols={[
              {
                h: "Date",
                cell: (t) => (
                  <Link
                    className='link whitespace-nowrap'
                    href={`/ledger/${t.id}`}>
                    {fmtDateTime(t.occurred_at)}
                  </Link>
                ),
              },
              {
                h: "Type",
                cell: (t) => (
                  <>
                    {TXN_LABEL[t.type]}
                    <div className='text-[11px] text-muted'>
                      {parties(t).join(" → ")}
                    </div>
                  </>
                ),
              },
              { h: "Amount", num: true, cell: (t) => money(t.amount_paise) },
              {
                h: "Status",
                cell: (t) => (
                  <Badge value={t.reversed ? "reversed" : t.status} />
                ),
              },
            ]}
          />
        </Panel>
      </div>
    </>
  );
}

/** A member's own position. Club-wide figures stay with finance. */
async function MyOverview() {
  const c = await ctx();
  const d = await c.db(async (q) => ({
    t: (await q("select * from ims.member_totals($1)", [c.me.id]))[0],
    rows: await reimbursements(q, { member: c.me.id, limit: 6 }),
  }));
  const { t } = d;
  return (
    <>
      <PageHeader title={`Hello, ${c.me.full_name.split(" ")[0]}`} sub='Your purchases and the money the club owes you'>
        {c.can("self.write") && (
          <>
            <Link className='btn btn-primary' href='/reimbursements/new'>
              Request reimbursement
            </Link>
            <Link className='btn' href='/purchases/new'>
              Request a purchase
            </Link>
          </>
        )}
      </PageHeader>
      <Stats
        items={[
          { label: "Still owed to you", value: money(t.outstanding), href: "/reimbursements?view=open", warn: t.outstanding > 0 },
          { label: "Paid back to you", value: money(t.returned), href: "/reimbursements?view=paid" },
          { label: "Being checked", value: money(t.unverified), href: "/reimbursements?view=check" },
          { label: "Left to deposit in the fund", value: money(t.pending_contribution), href: "/fund" },
        ]}
      />
      <Panel
        title='My reimbursements'
        actions={
          d.rows.length > 0 && (
            <Link className='link' href='/reimbursements'>
              See all
            </Link>
          )
        }>
        <ReimbursementTable
          rows={d.rows}
          empty={
            c.me.status === "active"
              ? "Nothing here yet. Bought something for the club? Request a reimbursement to get your money back."
              : "Your past payments are listed under My payments."
          }
        />
      </Panel>
    </>
  );
}
