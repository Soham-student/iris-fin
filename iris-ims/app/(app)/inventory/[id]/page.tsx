import Link from "next/link";
import { notFound } from "next/navigation";
import { ctx } from "@/lib/auth";
import { PageHeader, Panel, Table, Stats, Details } from "@/components/ui";
import { FormDialog } from "@/components/form";
import { Attachments, Uploader } from "@/components/attachments";
import { MoveDialog } from "@/components/move-dialog";
import { money, fmtDateTime, fmtDate, qty, nice } from "@/lib/format";
import { lookups, options } from "@/lib/queries";
import { attachmentsFor } from "@/lib/attachments";
import { seesAllPurchases } from "@/lib/access";
import { componentFields } from "../fields";

export default async function Component({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const c = await ctx();
  const d = await c.db(async (q) => {
    const [p] = await q("select co.*, s.name as supplier from ims.components co left join ims.suppliers s on s.id=co.supplier_id where co.id::text=$1", [id]);
    if (!p) return null;
    return {
      p,
      moves: await q("select sm.*, m.full_name, pr.name as project from ims.stock_movements sm left join ims.members m on m.id=sm.member_id left join ims.projects pr on pr.id=sm.project_id where sm.component_id=$1 order by sm.created_at desc limit 100", [p.id]),
      allocations: await q("select a.project_id as id, pr.name, a.qty from ims.project_allocations a join ims.projects pr on pr.id=a.project_id where a.component_id=$1 and a.qty>0", [p.id]),
      loans: await q("select l.member_id as id, m.full_name, l.qty from ims.tool_loans l join ims.members m on m.id=l.member_id where l.component_id=$1 and l.qty>0", [p.id]),
      purchases: await q("select i.id, i.purchase_id, p.po_no, p.purchase_date, i.qty, i.received_qty, i.unit_price_paise from ims.purchase_items i join ims.purchases p on p.id=i.purchase_id where i.component_id=$1 order by p.purchase_date desc limit 50", [p.id]),
      files: await attachmentsFor(q, "component", p.id),
      look: await lookups(q), suppliers: await options.suppliers(q), projects: await options.projects(q), members: await options.members(q),
    };
  });
  if (!d) notFound();
  const { p } = d;
  const manage = c.can("inventory.manage");
  const types = [
    ...(manage ? ["stock_in", "stock_out", "allocate", "return", "damaged", "repaired", "lost", "adjustment", "transfer"] : []),
    ...(p.is_tool && c.can("self.write") ? ["borrow", ...(manage ? [] : ["return"])] : []),
  ];

  return (
    <>
      <PageHeader title={p.name} sub={`${p.part_id} · ${p.category}`}>
        {manage && <>
          <Uploader entity="component" entityId={p.id} categories={[["photo", "Photo"], ["datasheet", "Datasheet"]]} />
          <FormDialog label="Edit" title="Edit component" action="saveComponent" hidden={{ id: p.id }} fields={componentFields(d.look, d.suppliers, p)} wide />
        </>}
        <MoveDialog componentId={p.id} types={types} projects={d.projects} members={d.members} locations={d.look.locations} isTool={p.is_tool} canManage={manage} me={c.me.id} />
      </PageHeader>
      <Stats items={[
        { label: "Total", value: `${qty(p.qty_total)} ${p.unit}` }, { label: "Available", value: qty(p.qty_available), warn: p.qty_available < p.min_stock },
        { label: "Allocated", value: qty(p.qty_allocated) }, { label: "Borrowed", value: qty(p.qty_borrowed) }, { label: "Damaged", value: qty(p.qty_damaged) },
      ]} />
      <Panel title="Details">
        {p.photo_doc_id && <img src={`/api/files/${p.photo_doc_id}?thumb=1`} alt={p.name} className="m-3 mb-0 h-28 rounded border border-line object-contain" />}
        <Details rows={[["Specifications", p.specs], ["Storage location", p.location], ["Minimum stock", qty(p.min_stock)], ["Unit cost", money(p.unit_cost_paise)],
          ["Supplier", p.supplier], ["Reusable tool", p.is_tool ? "Yes" : "No"], ["Last updated", fmtDateTime(p.updated_at)], ["Notes", p.notes]]} />
      </Panel>
      <div className="grid gap-x-4 lg:grid-cols-2">
        <Panel title="Allocated to projects">
          <Table rows={d.allocations} empty="Nothing allocated." cols={[{ h: "Project", cell: (r: any) => <Link className="link" href={`/projects/${r.id}`}>{r.name}</Link> }, { h: "Qty", num: true, cell: (r: any) => qty(r.qty) }]} />
        </Panel>
        <Panel title="Borrowed by">
          <Table rows={d.loans} empty="Nobody has this borrowed." cols={[{ h: "Member", cell: (r: any) => r.full_name }, { h: "Qty", num: true, cell: (r: any) => qty(r.qty) }]} />
        </Panel>
      </div>
      <Panel title="Stock movement history">
        <Table rows={d.moves} empty="No movements yet." cols={[
          { h: "When", cell: (r: any) => fmtDateTime(r.created_at) }, { h: "Movement", cell: (r: any) => nice(r.type) }, { h: "Qty", num: true, cell: (r: any) => qty(r.qty) },
          { h: "Project", cell: (r: any) => r.project ?? "—" }, { h: "Member", cell: (r: any) => r.full_name ?? "System" },
          { h: "Note", cell: (r: any) => r.note ?? (r.to_location ? `${r.from_location ?? "—"} → ${r.to_location}` : "—") },
        ]} />
      </Panel>
      <Panel title={seesAllPurchases(c.can) ? "Associated purchases" : "Your purchases of this part"}>
        <Table rows={d.purchases} empty="Not linked to any purchase." cols={[
          { h: "Purchase", cell: (r: any) => <Link className="link" href={`/purchases/${r.purchase_id}`}>{r.po_no}</Link> }, { h: "Date", cell: (r: any) => fmtDate(r.purchase_date) },
          { h: "Ordered", num: true, cell: (r: any) => qty(r.qty) }, { h: "Received", num: true, cell: (r: any) => qty(r.received_qty) }, { h: "Unit price", num: true, cell: (r: any) => money(r.unit_price_paise) },
        ]} />
      </Panel>
      <Panel title="Images and datasheets"><Attachments items={d.files} removable={manage} /></Panel>
    </>
  );
}
