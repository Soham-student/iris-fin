import Link from "next/link";
import { ctx } from "@/lib/auth";
import { PageHeader, Panel, Table, Badge, Pager, pageNo, PAGE_SIZE, type Search } from "@/components/ui";
import { FormDialog, SearchBox } from "@/components/form";
import { money, fmtDate } from "@/lib/format";
import { lookups, options } from "@/lib/queries";
import { projectFields } from "./fields";

export default async function Projects({ searchParams }: { searchParams: Promise<Search> }) {
  const s = await searchParams;
  const c = await ctx();
  const d = await c.db(async (q) => ({
    rows: await q(
      `select p.id, p.code, p.name, p.kind, p.status, p.deadline, p.budget_paise, p.category, m.full_name as lead, count(*) over() as total,
         coalesce((select sum(mn.paid_paise) from ims.purchases po join ims.purchase_money mn on mn.purchase_id=po.id where po.project_id=p.id),0) as spent,
         (select round(avg(fulfilment)*100) from ims.bom_status b where b.project_id=p.id) as completion
       from ims.projects p left join ims.members m on m.id=p.lead_id where ($1='' or p.name ilike '%'||$1||'%' or p.code ilike '%'||$1||'%') and ($3='' or p.kind=$3)
       order by p.status, p.name limit ${PAGE_SIZE} offset $2`, [s.q ?? "", (pageNo(s) - 1) * PAGE_SIZE, s.kind === "project" || s.kind === "event" ? s.kind : ""]),
    look: await lookups(q), members: await options.members(q),
  }));

  return (
    <>
      <PageHeader title="Projects / Events" sub="Everything the club spends money on, as a project or an event">
        {c.can("projects.manage") && <FormDialog label="New project / event" className="btn btn-primary" title="New project or event" action="saveProject" fields={projectFields(d.look, d.members)} wide />}
      </PageHeader>
      <Panel>
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-2">
          <SearchBox placeholder="Search projects and events" />
          {[["", "All"], ["project", "Projects"], ["event", "Events"]].map(([v, l]) => (
            <Link key={v} href={v ? `/projects?kind=${v}` : "/projects"} className={`btn ${(s.kind ?? "") === v ? "btn-primary" : ""}`}>{l}</Link>
          ))}
        </div>
        <Table rows={d.rows} empty="Nothing here yet." cols={[
          { h: "Name", cell: (r: any) => <><Link className="link" href={`/projects/${r.id}`}>{r.name}</Link><div className="text-[11px] text-muted">{r.code} {r.category ? `· ${r.category}` : ""}</div></> },
          { h: "Type", cell: (r: any) => <Badge value={r.kind} text={r.kind === "event" ? "Event" : "Project"} /> },
          { h: "Lead", cell: (r: any) => r.lead ?? "—" },
          { h: "Status", cell: (r: any) => <Badge value={r.status} /> },
          { h: "Deadline", cell: (r: any) => fmtDate(r.deadline) },
          { h: "Budget", num: true, cell: (r: any) => money(r.budget_paise) },
          { h: "Spent", num: true, cell: (r: any) => <span className={r.budget_paise && r.spent > r.budget_paise ? "text-[var(--bad)]" : ""}>{money(r.spent)}</span> },
          { h: "BOM", num: true, cell: (r: any) => (r.completion === null ? "—" : `${r.completion}%`) },
        ]} />
        <Pager search={s} total={d.rows[0]?.total ?? 0} path="/projects" />
      </Panel>
    </>
  );
}
