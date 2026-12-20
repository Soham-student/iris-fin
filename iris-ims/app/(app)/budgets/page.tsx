import Link from "next/link";
import { ctx } from "@/lib/auth";
import { money, fmtDate, todayIST } from "@/lib/format";
import { NoAccess, PageHeader, Panel, Stats, Table, Badge } from "@/components/ui";
import { FormDialog } from "@/components/form";

export default async function BudgetsPage() {
  const c = await ctx();
  if (!c.can("finance.view") && !c.can("projects.manage"))
    return <NoAccess title='Budgets' />;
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

    const [club] = await q<{ club_budget_paise: string }>(
      "select club_budget_paise from ims.settings",
    );
    const bills = await q(
      `select po.id, po.po_no, po.purchase_date, po.project_id, coalesce(s.name,'—') as supplier,
         coalesce((select string_agg(i.name, ', ' order by i.name) from ims.purchase_items i where i.purchase_id=po.id),'') as items,
         pm.paid_paise::bigint as paid_paise
       from ims.purchases po join ims.purchase_money pm on pm.purchase_id=po.id
       left join ims.suppliers s on s.id=po.supplier_id
       where po.status <> 'cancelled' and pm.paid_paise > 0
       order by po.purchase_date desc, po.po_no`,
    );
    const projects = await q(
      `select p.id, p.code, p.name, p.kind, p.status, p.start_date, p.deadline, p.budget_paise,
         ims.project_spent(p.id) as spent_paise,
         coalesce(bom.estimate,0)::bigint as bom_estimate_paise,
         coalesce(bom.to_buy,0)::bigint as bom_to_buy_paise
       from ims.projects p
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
    return { projects, bills, club: Number(club.club_budget_paise), forecast, nextStart, nextEnd };
  });

  const totalBudget = d.projects.reduce(
    (sum, p: any) => sum + Number(p.budget_paise),
    0,
  );
  const billsOf = (id: string | null) =>
    d.bills.filter((b: any) => (b.project_id ?? null) === id);
  const totalSpent = d.bills.reduce(
    (sum, b: any) => sum + Number(b.paid_paise),
    0,
  );
  const unassigned = billsOf(null);
  const unassignedSpent = unassigned.reduce(
    (sum, b: any) => sum + Number(b.paid_paise),
    0,
  );
  const groups: any[] = [
    ...d.projects.map((p: any) => ({ ...p, bills: billsOf(p.id) })),
    ...(unassigned.length
      ? [
          {
            id: null,
            name: "Not linked to a project or event",
            budget_paise: 0,
            spent_paise: unassignedSpent,
            bills: unassigned,
          },
        ]
      : []),
  ];
  const nextFiscalLabel = `${d.nextStart.slice(0, 4)}–${d.nextEnd.slice(0, 4)}`;

  return (
    <>
      <PageHeader
        title='Budgets'
        sub='The whole club budget, what has been used and on what, and what is left.'>
        {c.can("settings.manage") && (
          <FormDialog
            label='Set club budget'
            className='btn'
            title='Club budget'
            action='saveClubBudget'
            fields={[
              {
                name: "club_budget",
                label: "Total club budget (₹)",
                type: "money",
                value: d.club ? d.club / 100 : "",
              },
            ]}
          />
        )}
      </PageHeader>
      <Stats
        items={[
          { label: "Total club budget", value: money(d.club) },
          {
            label: "Budget used",
            value: money(totalSpent),
            note: "payments recorded on purchases",
          },
          {
            label: "Budget remaining",
            value: money(d.club - totalSpent),
            warn: totalSpent > d.club,
          },
          {
            label: "Set aside for projects / events",
            value: money(totalBudget),
            note: `${money(Math.max(d.club - totalBudget, 0))} not yet allocated`,
            warn: totalBudget > d.club,
          },
          {
            label: `Next FY estimate (${nextFiscalLabel})`,
            value: money(d.forecast.amount),
            note: `BOM shortfalls · ${d.forecast.project_count} planned`,
          },
        ]}
      />
      {d.club === 0 && (
        <p className='mb-3 text-[12.5px] text-muted'>
          No club budget has been set yet. An administrator can set it with
          “Set club budget”.
        </p>
      )}
      <h2 className='mb-2 mt-4 text-[17px] font-semibold'>
        Where the money was used
      </h2>
      {groups.map((g: any) => (
        <Panel
          key={g.id ?? "none"}
          title={`${g.name}${g.kind ? (g.kind === "event" ? " · Event" : " · Project") : ""}`}>
          <div className='border-b border-line px-4 py-4'>
            {g.budget_paise > 0 && (
              <div className='mb-3 h-2.5 overflow-hidden rounded-full bg-hover'>
                <div
                  className={`h-full rounded-full ${g.spent_paise > g.budget_paise ? "bg-[var(--bad)]" : "bg-accent"}`}
                  style={{ width: `${Math.min((g.spent_paise / g.budget_paise) * 100, 100)}%` }}
                />
              </div>
            )}
            <div className='flex flex-wrap gap-x-6 gap-y-1'>
              <span><b>{money(g.spent_paise)}</b> used{g.budget_paise > 0 && <> of {money(g.budget_paise)}</>}</span>
              {g.id && (
                <span className={g.spent_paise > g.budget_paise ? "text-[var(--bad)]" : "text-muted"}>
                  {g.spent_paise > g.budget_paise ? `${money(g.spent_paise - g.budget_paise)} over budget` : `${money(g.budget_paise - g.spent_paise)} left`}
                </span>
              )}
              {g.id && (
                <Link className='link sm:ml-auto' href={`/projects/${g.id}`}>Open {g.kind === "event" ? "event" : "project"}</Link>
              )}
            </div>
          </div>
          <Table
            rows={g.bills}
            empty='Nothing has been spent yet.'
            cols={[
              {
                h: "Purchase",
                cell: (b: any) => (
                  <Link className='link' href={`/purchases/${b.id}`}>{b.po_no}</Link>
                ),
              },
              { h: "Date", cell: (b: any) => fmtDate(b.purchase_date) },
              { h: "Supplier", cell: (b: any) => b.supplier },
              {
                h: "Items",
                cell: (b: any) => (
                  <div className='max-w-72 truncate' title={b.items}>{b.items || "—"}</div>
                ),
              },
              { h: "Amount used", num: true, cell: (b: any) => money(b.paid_paise) },
            ]}
          />
        </Panel>
      ))}
      <Panel title='Budget and BOM estimate by project / event'>
        <Table
          rows={d.projects}
          empty='No projects have been created.'
          cols={[
            {
              h: "Project / event",
              cell: (p: any) => (
                <>
                  <Link className='link' href={`/projects/${p.id}`}>
                    {p.name}
                  </Link>
                  <div className='text-[12.5px] text-muted'>{p.code}</div>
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
                    <div className='text-[12.5px] text-muted'>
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
        <p className='border-t border-line px-4 py-2 text-[12.5px] text-muted'>
          Next FY estimate sums the estimated cost of BOM shortages for projects
          starting in the next financial year, plus planned projects without a
          start date. Spend is calculated from recorded purchase payments.
        </p>
      </Panel>
    </>
  );
}
