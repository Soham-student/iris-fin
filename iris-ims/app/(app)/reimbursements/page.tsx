import Link from "next/link";
import { ctx } from "@/lib/auth";
import {
  PageHeader,
  Panel,
  Table,
  Tabs,
  Badge,
  Stats,
  Pager,
  pageNo,
  qs,
  PAGE_SIZE,
  type Search,
} from "@/components/ui";
import { FormDialog } from "@/components/form";
import { ReimbursementTable } from "@/components/reimbursements";
import { money, fmtDate } from "@/lib/format";
import { reimbursements } from "@/lib/queries";

const VIEWS = [["", "All"], ["check", "To check"], ["open", "Not paid back"], ["paid", "Paid back"]] as const;

export default async function Reimbursements({ searchParams }: { searchParams: Promise<Search> }) {
  const s = await searchParams;
  const c = await ctx();
  const all = c.can("finance.view");
  return all && s.tab === "claims" ? <Claims s={s} /> : <Requests s={s} all={all} />;
}

const AdminTabs = ({ current }: { current: string }) => (
  <Tabs
    current={current}
    tabs={[
      { id: "requests", label: "Member requests", href: "/reimbursements" },
      { id: "claims", label: "Claims to the college", href: "/reimbursements?tab=claims" },
    ]}
  />
);

/** What people paid from their own pocket. Finance sees everyone's; a member sees only their own. */
async function Requests({ s, all }: { s: Search; all: boolean }) {
  const c = await ctx();
  const view = VIEWS.some(([v]) => v === s.view) ? s.view : undefined;
  const d = await c.db(async (q) => ({
    rows: await reimbursements(q, { member: all ? undefined : c.me.id, view, offset: (pageNo(s) - 1) * PAGE_SIZE }),
    totals: (await q(
      `select coalesce(sum(contributed),0)::bigint as paid, coalesce(sum(returned),0)::bigint as returned, coalesce(sum(outstanding),0)::bigint as owed,
              coalesce(sum(unverified),0)::bigint as checking from ims.member_totals($1)`, [all ? null : c.me.id]))[0],
  }));
  const t = d.totals;
  return (
    <>
      <PageHeader
        title={all ? "Reimbursements" : "My reimbursements"}
        sub={all ? "Everyone's payments, and the money on its way back to them" : "What you paid for the club, and what has come back to you"}>
        {c.canRequest() && <Link className="btn btn-primary" href="/reimbursements/new">Request reimbursement</Link>}
      </PageHeader>
      <Stats
        items={[
          { label: all ? "Paid by members" : "You paid", value: money(t.paid) },
          { label: "Paid back", value: money(t.returned) },
          { label: all ? "Still owed to members" : "Still owed to you", value: money(t.owed), warn: t.owed > 0 },
          { label: "Being checked", value: money(t.checking), note: "Not verified by finance yet" },
        ]}
      />
      {all && <AdminTabs current="requests" />}
      <Panel>
        <nav aria-label="Filter requests" className="flex flex-wrap gap-1.5 border-b border-line p-3">
          {VIEWS.map(([v, label]) => (
            <Link key={v} href={`/reimbursements${qs({ view: v })}`} className={`btn ${(view ?? "") === v ? "btn-primary" : ""}`} aria-current={(view ?? "") === v ? "true" : undefined}>{label}</Link>
          ))}
        </nav>
        <ReimbursementTable rows={d.rows} people={all} canReview={c.can("finance.manage")}
          empty={view ? "Nothing matches this filter." : c.canRequest() ? "No requests yet. Bought something for the club? Request a reimbursement to get your money back." : "No payments recorded yet."} />
        <Pager search={{ view, page: s.page }} total={d.rows[0]?.total ?? 0} path="/reimbursements" />
      </Panel>
    </>
  );
}

async function Claims({ s }: { s: Search }) {
  const c = await ctx();
  const finance = c.can("finance.manage");
  const d = await c.db(async (q) => ({
    dash: (await q("select ims.dashboard() as d"))[0].d,
    projects: await q(
      "select id, name, kind from ims.projects order by kind, name",
    ),
    bills: await q(
      `select po.id, po.po_no, po.purchase_date, po.project_id, po.total_paise,
         coalesce(sp.name,'—') as supplier, pm.claimed_paise, pm.reimbursed_paise, pm.has_invoice,
         coalesce((select json_agg(json_build_object('id',c.id,'no',c.claim_no,'stage',c.stage) order by c.claim_no)
                   from ims.claim_purchases cp join ims.claims c on c.id=cp.claim_id
                   where cp.purchase_id=po.id),'[]'::json) as claims
       from ims.purchases po join ims.purchase_money pm on pm.purchase_id=po.id
       left join ims.suppliers sp on sp.id=po.supplier_id
       where po.status<>'cancelled'
       order by po.purchase_date desc, po.po_no limit 1000`,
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
  const groups: any[] = [
    ...d.projects.map((p: any) => ({ ...p, bills: d.bills.filter((b: any) => b.project_id === p.id) })),
    { id: null, name: "Not linked to a project or event", bills: d.bills.filter((b: any) => !b.project_id) },
  ]
    .filter((g) => g.bills.length)
    .map((g) => {
      const sum = (k: string) => g.bills.reduce((t: number, b: any) => t + Number(b[k]), 0);
      return { ...g, total: sum("total_paise"), claimed: sum("claimed_paise"), reimbursed: sum("reimbursed_paise") };
    });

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
      <AdminTabs current="claims" />
      {groups.map((g: any) => (
        <Panel
          key={g.id ?? "none"}
          title={`${g.name}${g.kind ? (g.kind === "event" ? " · Event" : " · Project") : ""}`}>
          <div className='flex flex-wrap gap-x-6 gap-y-1 border-b border-line px-3 py-2 text-[12.5px]'>
            <span>Bills: <b>{money(g.total)}</b></span>
            <span>Claimed: <b>{money(g.claimed)}</b></span>
            <span>Received from college: <b>{money(g.reimbursed)}</b></span>
          </div>
          <Table
            rows={g.bills}
            empty='No bills yet.'
            cols={[
              {
                h: "Bill",
                cell: (r: any) => (
                  <Link className='link whitespace-nowrap' href={`/purchases/${r.id}`}>
                    {r.po_no}
                  </Link>
                ),
              },
              { h: "Date", cell: (r: any) => fmtDate(r.purchase_date) },
              { h: "Supplier", cell: (r: any) => r.supplier },
              { h: "Amount", num: true, cell: (r: any) => money(r.total_paise) },
              { h: "Claimed", num: true, cell: (r: any) => money(r.claimed_paise) },
              { h: "Received", num: true, cell: (r: any) => money(r.reimbursed_paise) },
              {
                h: "Claims",
                cell: (r: any) =>
                  r.claims.length ? (
                    <div className='flex flex-wrap items-center gap-1'>
                      {r.claims.map((cl: any) => (
                        <span key={cl.id} className='whitespace-nowrap'>
                          <Link className='link' href={`/reimbursements/${cl.id}`}>{cl.no}</Link>{" "}
                          <Badge value={cl.stage} />
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span className='text-muted'>Not claimed</span>
                  ),
              },
              {
                h: "Invoice",
                cell: (r: any) =>
                  r.has_invoice ? "Yes" : <span className='text-[var(--bad)]'>Missing</span>,
              },
            ]}
          />
        </Panel>
      ))}
    </>
  );
}
