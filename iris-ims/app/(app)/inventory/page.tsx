import Link from "next/link";
import { ctx } from "@/lib/auth";
import { PageHeader, Panel, Table, Badge, Stats, Tabs, Pager, pageNo, PAGE_SIZE, type Search } from "@/components/ui";
import { FormDialog, SearchBox } from "@/components/form";
import { money, fmtDate, fmtDateTime, qty, nice } from "@/lib/format";
import { lookups, options } from "@/lib/queries";
import { componentFields } from "./fields";

export default async function Inventory({ searchParams }: { searchParams: Promise<Search> }) {
  const s = await searchParams;
  const c = await ctx();
  const moves = s.view === "movements";
  const offset = (pageNo(s) - 1) * PAGE_SIZE;
  const d = await c.db(async (q) => ({
    stats: (await q(`select count(*) as items, count(*) filter (where qty_available < min_stock) as low, coalesce(sum(qty_allocated),0) as allocated,
                       coalesce(sum(qty_damaged),0) as damaged, coalesce(sum(qty_borrowed),0) as borrowed, coalesce(round(sum(qty_total*unit_cost_paise)),0) as value from ims.components`))[0],
    rows: moves
      ? await q(`select sm.*, co.name, co.part_id, m.full_name, pr.name as project, count(*) over() as total from ims.stock_movements sm join ims.components co on co.id=sm.component_id
                 left join ims.members m on m.id=sm.member_id left join ims.projects pr on pr.id=sm.project_id
                 where $1='' or co.name ilike '%'||$1||'%' or co.part_id ilike '%'||$1||'%' order by sm.created_at desc limit ${PAGE_SIZE} offset $2`, [s.q ?? "", offset])
      : await q(`select *, count(*) over() as total from ims.components
                 where ($1='' or name ilike '%'||$1||'%' or part_id ilike '%'||$1||'%' or specs ilike '%'||$1||'%' or location ilike '%'||$1||'%')
                   and ($2='' or category=$2) and ($3='' or qty_available < min_stock) order by name limit ${PAGE_SIZE} offset $4`,
          [s.q ?? "", s.category ?? "", s.low ?? "", offset]),
    look: await lookups(q), suppliers: await options.suppliers(q),
  }));
  const x = d.stats;

  return (
    <>
      <PageHeader title="Inventory" sub="What the club has, where it is, and who is using it">
        <a className="btn" href="/api/export/inventory?format=xlsx">Export</a>
        {c.can("inventory.manage") && <FormDialog label="Add component" className="btn btn-primary" title="Add component" action="saveComponent" fields={componentFields(d.look, d.suppliers)} wide />}
      </PageHeader>
      <Stats items={[
        { label: "Parts listed", value: x.items }, { label: "Below minimum", value: x.low, warn: x.low > 0, href: "/inventory?low=1" },
        { label: "Units allocated", value: qty(x.allocated) }, { label: "Damaged / borrowed", value: `${qty(x.damaged)} / ${qty(x.borrowed)}` }, { label: "Stock value", value: money(x.value) },
      ]} />
      <Tabs current={moves ? "movements" : "stock"} tabs={[{ id: "stock", label: "Stock", href: "/inventory" }, { id: "movements", label: "Movement history", href: "/inventory?view=movements" }]} />
      <Panel>
        <div className="flex flex-wrap gap-2 border-b border-line px-4 py-3">
          <SearchBox placeholder="Search name, part ID, location" />
          {!moves && <form method="get" className="flex flex-wrap items-center gap-2">
            {s.q && <input type="hidden" name="q" value={s.q} />}
            <select name="category" defaultValue={s.category ?? ""} className="input !w-auto" aria-label="Category">
              <option value="">All categories</option>{d.look.categories.map((v) => <option key={v}>{v}</option>)}
            </select>
            <label className="flex items-center gap-1.5"><input type="checkbox" name="low" value="1" defaultChecked={s.low === "1"} /> Low stock only</label>
            <button className="btn">Apply</button>
          </form>}
        </div>
        {moves ? (
          <Table rows={d.rows} empty="No movements yet." cols={[
            { h: "When", cell: (r: any) => fmtDateTime(r.created_at) },
            { h: "Part", cell: (r: any) => <Link className="link" href={`/inventory/${r.component_id}`}>{r.part_id} {r.name}</Link> },
            { h: "Movement", cell: (r: any) => nice(r.type) },
            { h: "Qty", num: true, cell: (r: any) => qty(r.qty) },
            { h: "Project", cell: (r: any) => r.project ?? "—" },
            { h: "Member", cell: (r: any) => r.full_name ?? "System" },
            { h: "Note", cell: (r: any) => r.note ?? (r.to_location ? `${r.from_location ?? "—"} → ${r.to_location}` : "—") },
          ]} />
        ) : (
          <Table rows={d.rows} empty="No components match." cols={[
            { h: "Part", cell: (r: any) => (
              <span className="flex items-center gap-2">
                {r.photo_doc_id && <img loading="lazy" src={`/api/files/${r.photo_doc_id}?thumb=1`} alt="" className="size-7 rounded object-cover" />}
                <span><Link className="link" href={`/inventory/${r.id}`}>{r.name}</Link><span className="block text-[12.5px] text-muted">{r.part_id}</span></span>
              </span>) },
            { h: "Category", cell: (r: any) => r.category },
            { h: "Location", cell: (r: any) => r.location ?? "—" },
            { h: "Total", num: true, cell: (r: any) => `${qty(r.qty_total)} ${r.unit}` },
            { h: "Available", num: true, cell: (r: any) => <b>{qty(r.qty_available)}</b> },
            { h: "Allocated", num: true, cell: (r: any) => qty(r.qty_allocated) },
            { h: "Damaged", num: true, cell: (r: any) => qty(r.qty_damaged) },
            { h: "Min", num: true, cell: (r: any) => qty(r.min_stock) },
            { h: "Unit cost", num: true, cell: (r: any) => money(r.unit_cost_paise) },
            { h: "Stock", cell: (r: any) => r.qty_available < r.min_stock ? <Badge value="low" text="Low" /> : <Badge value="ok" text="OK" /> },
            { h: "Updated", cell: (r: any) => fmtDate(r.updated_at) },
          ]} />
        )}
        <Pager search={s} total={d.rows[0]?.total ?? 0} path="/inventory" />
      </Panel>
    </>
  );
}
