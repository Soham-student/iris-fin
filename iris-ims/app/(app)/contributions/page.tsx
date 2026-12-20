import Link from "next/link";
import { ctx } from "@/lib/auth";
import { PageHeader, Panel, Stats, Table, Badge } from "@/components/ui";
import { TxnDialog } from "@/components/txn-dialog";
import { money, fmtDate } from "@/lib/format";
import { txnOptions } from "@/lib/txn-options";
import type { Search } from "@/components/ui";

export default async function Contributions({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  const s = await searchParams;
  const c = await ctx();
  const finance = c.can("finance.manage");
  const owedOnly = s.owed === "1";
  const d = await c.db(async (q) => ({
    rows: await q<any>("select * from ims.bill_contributions()"),
    seesAll: (
      await q<{ ok: boolean }>(
        "select ims.has_perm('finance.view') or member_totals_visible as ok from ims.settings",
      )
    )[0].ok,
    pools: await q("select 1 from ims.funds where is_active limit 1"),
    o: await txnOptions(q, c.me, finance),
  }));

  // project / event -> bill -> people
  const projects: any[] = [];
  for (const r of d.rows) {
    const pKey = r.project_id ?? "none";
    let p = projects.find((x) => x.key === pKey);
    if (!p) projects.push((p = { key: pKey, id: r.project_id, name: r.project, bills: [] }));
    let b = p.bills.find((x: any) => x.id === r.purchase_id);
    if (!b)
      p.bills.push(
        (b = { id: r.purchase_id, po_no: r.po_no, date: r.purchase_date, total: Number(r.total), people: [] }),
      );
    b.people.push(r);
  }
  const sum = (rows: any[], k: string) => rows.reduce((t, r) => t + Number(r[k] ?? 0), 0);
  for (const p of projects) {
    for (const b of p.bills) {
      b.contributed = sum(b.people, "contributed");
      b.returned = sum(b.people, "returned");
      b.owed = sum(b.people, "owed");
    }
    if (owedOnly) p.bills = p.bills.filter((b: any) => b.owed > 0);
    p.contributed = sum(p.bills, "contributed");
    p.owed = sum(p.bills, "owed");
  }
  const shown = projects.filter((p) => p.bills.length);
  const allBills = projects.flatMap((p) => p.bills);
  const pending = d.rows.reduce(
    (t: number, r: any) => t + (r.share == null ? 0 : Math.max(Number(r.share) - Number(r.contributed), 0)),
    0,
  );

  return (
    <>
      <PageHeader
        title='Contributions'
        sub='Who paid for each bill, and who gets what back when it is reimbursed'>
        <Link className={`btn ${owedOnly ? "btn-primary" : ""}`} href={owedOnly ? "/contributions" : "/contributions?owed=1"}>
          {owedOnly ? "Showing: money still owed" : "Only money still owed"}
        </Link>
      </PageHeader>
      <Stats
        items={[
          { label: "Paid in by members", value: money(sum(allBills, "contributed")) },
          { label: "Paid back so far", value: money(sum(allBills, "returned")) },
          { label: "Still to be paid back", value: money(sum(allBills, "owed")), warn: sum(allBills, "owed") > 0 },
          { label: "Shares not yet paid", value: money(pending), warn: pending > 0 },
        ]}
      />
      {!d.seesAll && (
        <p className='mb-3 text-[12.5px] text-muted'>
          Only your own contributions are shown. Everyone's are visible to finance officers.
        </p>
      )}
      {shown.length === 0 && (
        <Panel>
          <p className='p-4 text-muted'>
            Nothing here yet. Open a purchase and use “Split between people” to say who is chipping in,
            then record each person's payment.
          </p>
        </Panel>
      )}
      {shown.map((p) => (
        <Panel key={p.key} title={p.name}>
          <div className='flex flex-wrap gap-x-6 gap-y-1 border-b border-line px-4 py-2 text-[12.5px]'>
            <span>Paid in: <b>{money(p.contributed)}</b></span>
            <span>Still to be paid back: <b>{money(p.owed)}</b></span>
            {p.id && <Link className='link' href={`/projects/${p.id}`}>Open</Link>}
          </div>
          {p.bills.map((b: any) => (
            <div key={b.id} className='border-b border-line last:border-b-0'>
              <div className='flex flex-wrap items-center gap-x-4 gap-y-1 bg-panel-head px-4 py-2.5 text-[12.5px]'>
                <Link className='link font-medium' href={`/purchases/${b.id}`}>{b.po_no}</Link>
                <span className='text-muted'>{fmtDate(b.date)}</span>
                <span>Bill {money(b.total)}</span>
                <span>Paid in {money(b.contributed)}</span>
                {b.owed > 0 && <Badge value='unpaid' text={`${money(b.owed)} to be paid back`} />}
                {b.owed <= 0 && b.returned > 0 && <Badge value='paid' text='All paid back' />}
              </div>
              <Table
                rows={b.people}
                empty=''
                cols={[
                  {
                    h: "Person",
                    cell: (r: any) =>
                      r.member_id ? (
                        <Link className='link' href={`/members/${r.member_id}`}>{r.holder}</Link>
                      ) : (
                        r.holder
                      ),
                  },
                  { h: "Share", num: true, cell: (r: any) => (r.share == null ? "—" : money(r.share)) },
                  { h: "Paid", num: true, cell: (r: any) => money(r.contributed) },
                  { h: "Paid back", num: true, cell: (r: any) => money(r.returned) },
                  { h: "To get back", num: true, cell: (r: any) => <b>{money(r.owed)}</b> },
                  {
                    h: "",
                    hide: !finance,
                    cell: (r: any) =>
                      r.member_id && r.owed > 0 ? (
                        <TxnDialog
                          o={d.o}
                          label='Pay back'
                          title={`Pay back ${r.holder} for ${b.po_no}`}
                          types={["repayment"]}
                          preset={{ type: "repayment", receiver_id: r.member_id, purchase_id: b.id }}
                          className='btn btn-sm'
                        />
                      ) : null,
                  },
                ]}
              />
            </div>
          ))}
        </Panel>
      ))}
      {d.pools.length > 0 && (
        <p className='mt-2 text-[12.5px] text-muted'>
          Optional pooled deposits are on a <Link className='link' href='/pools'>separate page</Link>.
        </p>
      )}
    </>
  );
}
