import Link from "next/link";
import { ctx } from "@/lib/auth";
import { money } from "@/lib/format";
import { PageHeader, Panel, Pager, Tabs, Table, Badge, qs, type Search } from "@/components/ui";
import { TxnTable, TxnFilters } from "@/components/txn";
import { TxnDialog } from "@/components/txn-dialog";
import { options, txnQuery, type Txn } from "@/lib/queries";
import { txnOptions } from "@/lib/txn-options";

export default async function Ledger({ searchParams }: { searchParams: Promise<Search> }) {
  const s = await searchParams;
  const c = await ctx();
  const audit = s.view === "reconcile" && c.can("finance.view");
  const years = s.view === "years" && c.can("finance.view");
  const academic = s.basis === "academic";
  const d = await c.db(async (q) => {
    const { sql, params } = txnQuery(s);
    const start: number = years ? (await q("select case when $1 then ay_start_month else fy_start_month end as m from ims.settings", [academic]))[0].m : 1;
    return {
      start, years: years ? await q("select * from ims.year_report($1)", [start]) : [],
      rows: audit || years ? [] : await q<Txn>(sql, params), checks: audit ? await q("select * from ims.reconcile()") : [],
      members: await options.members(q), projects: await options.projects(q), o: await txnOptions(q, c.me, c.can("finance.manage")),
    };
  });
  // A year runs from the 1st of its starting month to the day before that date a year later.
  const from = (y: number) => `${y}-${String(d.start).padStart(2, "0")}-01`;
  const to = (y: number) => new Date(Date.UTC(y + 1, d.start - 1, 0)).toISOString().slice(0, 10);
  const yearName = (y: number) => (d.start === 1 ? `${y}` : `${y}–${String(y + 1).slice(2)}`);
  const exportQs = qs(s, { page: undefined, view: undefined, basis: undefined });
  const join = exportQs ? `${exportQs}&` : "?";

  return (
    <>
      <PageHeader title="Financial Ledger" sub={c.can("finance.view") ? "Every rupee, in one place" : "Transactions you are part of"}>
        <a className="btn" href={`/api/export/ledger${join}format=csv`}>CSV</a>
        <a className="btn" href={`/api/export/ledger${join}format=xlsx`}>Excel</a>
        <TxnDialog o={d.o} className="btn btn-primary" />
      </PageHeader>
      {c.can("finance.view") && <Tabs current={audit ? "reconcile" : years ? "years" : "all"} tabs={[{ id: "all", label: "Transactions", href: "/ledger" }, { id: "years", label: "By year", href: "/ledger?view=years" }, { id: "reconcile", label: "Reconciliation", href: "/ledger?view=reconcile" }]} />}
      {audit ? (
        <Panel title="Integrity checks">
          <Table rows={d.checks} cols={[
            { h: "Check", cell: (r: any) => r.check_name },
            { h: "Found", num: true, cell: (r: any) => r.problems },
            { h: "Result", cell: (r: any) => <Badge value={r.problems ? "pending" : "ok"} text={r.problems ? "Needs attention" : "OK"} /> },
          ]} />
        </Panel>
      ) : years ? (
        <Panel title={academic ? "Academic years" : "Financial years"} actions={
          <Link className="btn btn-sm" href={academic ? "/ledger?view=years" : "/ledger?view=years&basis=academic"}>Show {academic ? "financial" : "academic"} years</Link>
        }>
          <Table rows={d.years} cols={[
            { h: "Year", cell: (r: any) => <Link className="link whitespace-nowrap" href={`/ledger?from=${from(r.yr)}&to=${to(r.yr)}`}>{yearName(r.yr)}</Link> },
            { h: "Expenditure", num: true, cell: (r: any) => money(r.spent) },
            { h: "Paid by members", num: true, cell: (r: any) => money(r.member_money) },
            { h: "From college", num: true, cell: (r: any) => money(r.from_college) },
            { h: "Repaid to members", num: true, cell: (r: any) => money(r.repaid) },
            { h: "Fund deposits", num: true, cell: (r: any) => money(r.fund_deposits) },
            { h: "Owed to members at year end", num: true, cell: (r: any) => money(r.owed_members) },
            { h: "Owed to fund at year end", num: true, cell: (r: any) => money(r.owed_fund) },
          ]} />
          <p className="border-t border-line px-3 py-2 text-[11.5px] text-muted">Amounts still owed carry forward into the next year. An opening balance counts in the year of its date. Choose a year to see its entries and export them.</p>
        </Panel>
      ) : (
        <Panel>
          <TxnFilters search={s} members={d.members} projects={d.projects} />
          <TxnTable rows={d.rows} />
          <Pager search={s} total={d.rows[0]?.total ?? 0} path="/ledger" />
        </Panel>
      )}
    </>
  );
}
