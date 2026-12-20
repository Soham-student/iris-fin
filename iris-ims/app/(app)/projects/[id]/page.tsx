import Link from "next/link";
import { notFound } from "next/navigation";
import { ctx } from "@/lib/auth";
import {
  PageHeader,
  Panel,
  Table,
  Stats,
  Details,
  Badge,
} from "@/components/ui";
import { FormDialog } from "@/components/form";
import { Attachments, Uploader } from "@/components/attachments";
import { money, fmtDate, qty } from "@/lib/format";
import { lookups, options } from "@/lib/queries";
import { attachmentsFor } from "@/lib/attachments";
import { projectFields } from "../fields";
import { seesAllPurchases } from "@/lib/access";

export default async function Project({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const c = await ctx();
  const d = await c.db(async (q) => {
    const [p] = await q(
      "select p.*, ims.project_spent(p.id) as spent, m.full_name as lead from ims.projects p left join ims.members m on m.id=p.lead_id where p.id::text=$1",
      [id],
    );
    if (!p) return null;
    return {
      p,
      team: await q(
        "select m.id, m.full_name, m.club_title from ims.project_members pm join ims.members m on m.id=pm.member_id where pm.project_id=$1 order by m.full_name",
        [p.id],
      ),
      purchases: await q(
        "select p.id, p.po_no, p.purchase_date, p.status, p.total_paise, m.paid_paise from ims.purchases p join ims.purchase_money m on m.purchase_id=p.id where p.project_id=$1 order by p.purchase_date desc limit 100",
        [p.id],
      ),
      allocations: await q(
        "select co.id, co.name, co.part_id, a.qty from ims.project_allocations a join ims.components co on co.id=a.component_id where a.project_id=$1 and a.qty>0 order by co.name",
        [p.id],
      ),
      bom: (
        await q(
          "select count(*) as lines, round(avg(fulfilment)*100) as completion, count(*) filter (where shortage_qty>0) as short from ims.bom_status where project_id=$1",
          [p.id],
        )
      )[0],
      files: await attachmentsFor(q, "project", p.id),
      look: await lookups(q),
      members: await options.members(q),
    };
  });
  if (!d) notFound();
  const { p } = d;
  const manage = c.can("projects.manage");
  const lead = p.lead_id === c.me.id;
  const spent: number | null = p.spent; // null: this viewer may not see the club's purchases
  const inTeam = lead || d.team.some((m: any) => m.id === c.me.id);

  return (
    <>
      <PageHeader
        title={p.name}
        sub={
          <>
            {p.code} · {p.kind === "event" ? "Event" : "Project"} · <Badge value={p.status} />
          </>
        }>
        {manage && (
          <FormDialog
            label='Edit'
            title={p.kind === 'event' ? 'Edit event' : 'Edit project'}
            action='saveProject'
            hidden={{ id: p.id }}
            fields={projectFields(d.look, d.members, p)}
            wide
          />
        )}
        {manage && (
          <FormDialog
            label='Team'
            title='Assigned members'
            action='projectMembers'
            hidden={{ project_id: p.id }}>
            <div className='grid grid-cols-2 gap-1.5'>
              {d.members.map(([v, l]) => (
                <label key={v} className='flex gap-2'>
                  <input
                    type='checkbox'
                    name='member'
                    value={v}
                    defaultChecked={d.team.some((m: any) => m.id === v)}
                  />
                  {l}
                </label>
              ))}
            </div>
          </FormDialog>
        )}
        <Link className='btn btn-primary' href={`/bom?project=${p.id}`}>
          Open BOM
        </Link>
      </PageHeader>
      <Stats
        items={[
          { label: "Allocated budget", value: money(p.budget_paise) },
          ...(spent === null
            ? []
            : [
                { label: "Actual expenditure", value: money(spent) },
                {
                  label: "Budget left",
                  value: money(p.budget_paise - spent),
                  warn: p.budget_paise > 0 && spent > p.budget_paise,
                },
              ]),
          {
            label: "BOM completion",
            value: d.bom.completion === null ? "—" : `${d.bom.completion}%`,
            note: `${d.bom.lines} lines, ${d.bom.short} short`,
          },
          { label: "Team size", value: d.team.length },
        ]}
      />
      <Panel title='Details'>
        <Details
          rows={[
            ["Lead", p.lead],
            ["Category", p.category],
            ["Start", fmtDate(p.start_date)],
            ["Deadline", fmtDate(p.deadline)],
            ["Description", p.description],
            ["Notes", p.notes],
          ]}
        />
      </Panel>
      <div className='grid gap-x-4 lg:grid-cols-2'>
        <Panel title='Assigned members'>
          <Table
            rows={d.team}
            empty='No members assigned.'
            cols={[
              {
                h: "Member",
                cell: (m: any) => (
                  <Link className='link' href={`/members/${m.id}`}>
                    {m.full_name}
                  </Link>
                ),
              },
              { h: "Role", cell: (m: any) => m.club_title ?? "Member" },
            ]}
          />
        </Panel>
        <Panel title='Allocated inventory'>
          <Table
            rows={d.allocations}
            empty='Nothing allocated.'
            cols={[
              {
                h: "Part",
                cell: (r: any) => (
                  <Link className='link' href={`/inventory/${r.id}`}>
                    {r.part_id} {r.name}
                  </Link>
                ),
              },
              { h: "Qty", num: true, cell: (r: any) => qty(r.qty) },
            ]}
          />
        </Panel>
      </div>
      <Panel title={seesAllPurchases(c.can) ? "Purchases" : "Your purchases for this project"}>
        <Table
          rows={d.purchases}
          empty='No purchases linked.'
          cols={[
            {
              h: "Purchase",
              cell: (r: any) => (
                <Link className='link' href={`/purchases/${r.id}`}>
                  {r.po_no}
                </Link>
              ),
            },
            { h: "Date", cell: (r: any) => fmtDate(r.purchase_date) },
            { h: "Status", cell: (r: any) => <Badge value={r.status} /> },
            { h: "Total", num: true, cell: (r: any) => money(r.total_paise) },
            { h: "Paid", num: true, cell: (r: any) => money(r.paid_paise) },
          ]}
        />
      </Panel>
      <Panel
        title='Documents'
        actions={
          (manage || inTeam) && (
            <Uploader
              entity='project'
              entityId={p.id}
              categories={[
                ["project", "Project document"],
                ["datasheet", "Datasheet"],
                ["bom", "BOM file"],
                ["quotation", "Quotation"],
              ]}
              accept='image/png,image/jpeg,image/webp,application/pdf,.csv,.xlsx'
            />
          )
        }>
        <Attachments items={d.files} removable={manage} />
      </Panel>
    </>
  );
}
