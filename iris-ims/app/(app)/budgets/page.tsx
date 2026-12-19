import Link from "next/link";
import { ctx } from "@/lib/auth";
import { money, fmtDate, todayIST } from "@/lib/format";
import { PageHeader, Panel, Stats, Table, Badge } from "@/components/ui";

export default async function BudgetsPage() {
  const c = await ctx();
  const d = await c.db(async (q) => {
    const [settings] = await q<{ fy_start_month: number }>(
      "select fy_start_month from ims.settings",
    );
    const today = todayIST();
    const [yearText, monthText] = today.split("-");
    const year = Number(yearText);
    const month = Number(monthText);
    const currentFiscalStartYear =
      month >= settings.fy_start_month ? year : year - 1;
    const nextStartYear = currentFiscalStartYear + 1;
    const nextStart = `${nextStartYear}-${String(settings.fy_start_month).padStart(2, "0")}-01`;
    const nextEnd = `${nextStartYear + 1}-${String(settings.fy_start_month).padStart(2, "0")}-01`;

    const projects = await q(
      `select p.id, p.code, p.name, p.status, p.start_date, p.deadline, p.budget_paise,
         coalesce(spent.amount,0)::bigint as spent_paise,
         coalesce(bom.estimate,0)::bigint as bom_estimate_paise,
         coalesce(bom.to_buy,0)::bigint as bom_to_buy_paise
       from ims.projects p
       left join lateral (
         select sum(pm.paid_paise)::bigint as amount
         from ims.purchases po join ims.purchase_money pm on pm.purchase_id=po.id
         where po.project_id=p.id
       ) spent on true
       left join lateral (
         select sum(round(b.required_qty * b.est_unit_cost_paise))::bigint as estimate,
                sum(round(b.shortage_qty * b.est_unit_cost_paise))::bigint as to_buy
         from ims.bom_status b where b.project_id=p.id
       ) bom on true
       where p.status <> 'cancelled'
       order by p.status, p.name`,
    );
    const [forecast] = await q(
      `select coalesce(sum(round(b.shortage_qty * b.est_unit_cost_paise)),0)::bigint as amount,
              count(distinct p.id)::int as project_count
       from ims.projects p join ims.bom_status b on b.project_id=p.id
       where p.status in ('planning','active')
         and ((p.start_date >= $1::date and p.start_date < $2::date)
              or (p.status='planning' and p.start_date is null))`,
      [nextStart, nextEnd],
    );
    return { projects, forecast, nextStart, nextEnd };
  });

  const totalBudget = d.projects.reduce(
    (sum, p: any) => sum + Number(p.budget_paise),
    0,
  );
  const totalSpent = d.projects.reduce(
    (sum, p: any) => sum + Number(p.spent_paise),
    0,
  );
  const totalRemaining = d.projects.reduce(
    (sum, p: any) =>
      sum + Math.max(Number(p.budget_paise) - Number(p.spent_paise), 0),
    0,
  );
  const nextFiscalLabel = `${d.nextStart.slice(0, 4)}–${d.nextEnd.slice(0, 4)}`;

  return (
    <>
      <PageHeader
        title='Budgets'
        sub='Project allocations, spend, remaining funds, and next-year estimates.'
      />
      <Stats
        items={[
          { label: "Allocated project budget", value: money(totalBudget) },
          { label: "Budget used", value: money(totalSpent) },
          {
            label: "Budget remaining",
            value: money(totalRemaining),
            warn: totalSpent > totalBudget,
          },
          {
            label: `Next FY estimate (${nextFiscalLabel})`,
            value: money(d.forecast.amount),
            note: `BOM shortfalls · ${d.forecast.project_count} planned projects`,
          },
        ]}
      />
      <Panel title='Project budgets'>
        <Table
          rows={d.projects}
          empty='No projects have been created.'
          cols={[
            {
              h: "Project",
              cell: (p: any) => (
                <>
                  <Link className='link' href={`/projects/${p.id}`}>
                    {p.name}
                  </Link>
                  <div className='text-[11px] text-muted'>{p.code}</div>
                </>
              ),
            },
            { h: "Status", cell: (p: any) => <Badge value={p.status} /> },
            {
              h: "Dates",
              cell: (p: any) => (
                <>
                  {fmtDate(p.start_date)}
                  {p.deadline ? (
                    <div className='text-[11px] text-muted'>
                      Due {fmtDate(p.deadline)}
                    </div>
                  ) : null}
                </>
              ),
            },
            {
              h: "Allocated",
              num: true,
              cell: (p: any) => money(p.budget_paise),
            },
            { h: "Used", num: true, cell: (p: any) => money(p.spent_paise) },
            {
              h: "Remaining",
              num: true,
              cell: (p: any) => (
                <span
                  className={
                    p.spent_paise > p.budget_paise ? "text-[var(--bad)]" : ""
                  }>
                  {money(Math.max(p.budget_paise - p.spent_paise, 0))}
                </span>
              ),
            },
            {
              h: "BOM estimate",
              num: true,
              cell: (p: any) => money(p.bom_estimate_paise),
            },
            {
              h: "Estimated to buy",
              num: true,
              cell: (p: any) => money(p.bom_to_buy_paise),
            },
          ]}
        />
        <p className='border-t border-line px-3 py-2 text-[11.5px] text-muted'>
          Next FY estimate sums the estimated cost of BOM shortages for projects
          starting in the next financial year, plus planned projects without a
          start date. Project spend is calculated from recorded purchase
          payments.
        </p>
      </Panel>
    </>
  );
}
