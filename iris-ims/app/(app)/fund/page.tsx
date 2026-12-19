import Link from "next/link";
import { ctx } from "@/lib/auth";
import { PageHeader, Panel, Table, Stats, Tabs, Pager, Badge, pageNo, PAGE_SIZE, type Search } from "@/components/ui";
import { FormDialog } from "@/components/form";
import { TxnDialog } from "@/components/txn-dialog";
import { money, fmtDateTime, TXN_LABEL } from "@/lib/format";
import { options, lookups } from "@/lib/queries";
import { txnOptions } from "@/lib/txn-options";
import type { Field } from "@/components/form";

export default async function Fund({ searchParams }: { searchParams: Promise<Search> }) {
  const s = await searchParams;
  const c = await ctx();
  const finance = c.can("finance.manage");
  const d = await c.db(async (q) => {
    const funds = await q("select * from ims.fund_totals()");
    const f = funds.find((x) => x.fund_id === s.fund) ?? funds[0];
    return {
      funds, f,
      deposits: f ? await q("select member_id as id, full_name, target_paise, target, deposit from ims.fund_deposits($1)", [f.fund_id]) : [],
      seesAll: (await q("select ims.has_perm('finance.view') or member_totals_visible as ok from ims.settings"))[0].ok,
      history: f ? await q("select * from ims.fund_history($1,$2,$3)", [f.fund_id, PAGE_SIZE, (pageNo(s) - 1) * PAGE_SIZE]) : [],
      meta: f ? (await q("select * from ims.funds where id=$1", [f.fund_id]))[0] : null,
      departments: (await lookups(q)).departments, projects: await options.projects(q),
      o: await txnOptions(q, c.me, finance),
    };
  });
  const { f } = d;
  const own = d.deposits.find((x: any) => x.id === c.me.id);
  const fundFields = (v: any = {}): Field[] => [
    { name: "name", label: "Fund name", required: true, value: v.name },
    { name: "contribution", label: "Contribution per member (₹)", type: "money", required: true, value: v.contribution_paise ? v.contribution_paise / 100 : "" },
    { name: "department_id", label: "Department fund (optional)", type: "select", options: d.departments, value: v.department_id },
    { name: "project_id", label: "Project fund (optional)", type: "select", options: d.projects, value: v.project_id },
  ];

  return (
    <>
      <PageHeader title="Common Fund" sub="Deposits here are kept separate from personal purchase advances">
        {finance && <FormDialog label="New fund" title="New fund" action="saveFund" fields={fundFields()} />}
        {finance && f && <FormDialog label="Edit fund" title="Edit fund" action="saveFund" hidden={{ id: f.fund_id }} fields={[...fundFields(d.meta), { name: "is_active", label: "Fund is active", type: "checkbox", value: d.meta.is_active }]} />}
        {f && <TxnDialog o={d.o} label="Deposit" title="Record deposit" types={["fund_deposit"]} preset={{ fund_id: f.fund_id }} className="btn btn-primary" />}
        {f && finance && <TxnDialog o={d.o} label="Spend or withdraw" title="Fund payment" types={["fund_purchase", "fund_withdrawal"]} preset={{ fund_id: f.fund_id }} />}
      </PageHeader>
      {d.funds.length > 1 && <Tabs current={f.fund_id} tabs={d.funds.map((x: any) => ({ id: x.fund_id, label: x.name, href: `/fund?fund=${x.fund_id}` }))} />}
      {!f ? <Panel><p className="p-4 text-muted">No fund yet. The common fund is optional; create one to start collecting.</p></Panel> : <>
        {!c.can("finance.view") ? <Stats items={[
          { label: "Your target", value: money(own?.target) },
          { label: "You have deposited", value: money(own?.deposit) },
          { label: "Left to deposit", value: money(own ? Math.max(own.target - own.deposit, 0) : 0), warn: own?.deposit < own?.target },
        ]} /> : <Stats items={[
          { label: "Target per member", value: money(f.contribution) },
          { label: "Target total", value: money(f.target) },
          { label: "Collected", value: money(f.collected) },
          { label: "Pending contributions", value: money(f.pending), warn: f.pending > 0 },
          { label: "Available balance", value: money(f.balance) },
          { label: "Spent from fund", value: money(f.spent) },
          { label: "College money credited", value: money(f.reimbursed) },
          { label: "Still to be returned to fund", value: money(f.awaiting_restore) },
        ]} />}
        {d.seesAll && <Panel title="Member deposits">
          <Table rows={d.deposits} cols={[
            { h: "Member", cell: (r: any) => <Link className="link" href={`/members/${r.id}`}>{r.full_name}</Link> },
            { h: "Target", num: true, cell: (r: any) => money(r.target) },
            { h: "Deposited", num: true, cell: (r: any) => money(r.deposit) },
            { h: "Pending", num: true, cell: (r: any) => money(Math.max(r.target - r.deposit, 0)) },
            { h: "Status", cell: (r: any) => <Badge value={r.deposit >= r.target ? "paid" : r.deposit > 0 ? "partial" : "pending"} text={r.deposit >= r.target ? "Complete" : r.deposit > 0 ? "Part paid" : "Not paid"} /> },
            { h: "", hide: !finance, cell: (r: any) => <FormDialog label="Set target" title={`Target for ${r.full_name}`} className="btn btn-sm" action="fundTarget" hidden={{ fund_id: f.fund_id, member_id: r.id }}
              fields={[{ name: "target", label: "Target (₹)", type: "money", value: r.target_paise === null ? "" : r.target_paise / 100, hint: "Blank = the fund's standard amount" }]} /> },
          ]} />
        </Panel>}
        <Panel title={d.seesAll ? "Fund transaction history" : "Your fund transactions"}>
          <Table rows={d.history} empty="No movements yet." cols={[
            { h: "Date", cell: (r: any) => fmtDateTime(r.occurred_at) },
            { h: "Transaction", cell: (r: any) => finance ? <Link className="link" href={`/ledger/${r.txn_id}`}>{r.txn_no}</Link> : r.txn_no },
            { h: "Type", cell: (r: any) => TXN_LABEL[r.type] },
            { h: "Member / purchase", cell: (r: any) => r.member ?? r.po_no ?? "—" },
            { h: "Money in", num: true, cell: (r: any) => (r.amount > 0 ? money(r.amount) : "") },
            { h: "Money out", num: true, cell: (r: any) => (r.amount < 0 ? money(-r.amount) : "") },
            { h: "Status", cell: (r: any) => <Badge value={r.status} /> },
          ]} />
          <Pager search={s} total={d.history[0]?.total ?? 0} path="/fund" />
        </Panel>
      </>}
    </>
  );
}
