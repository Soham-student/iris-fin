import Link from "next/link";
import { ctx } from "@/lib/auth";
import { PageHeader, Panel, Table, Stats, Badge } from "@/components/ui";
import {
  FormDialog,
  ActionForm,
  ActionButton,
  type Field,
} from "@/components/form";
import { money, qty } from "@/lib/format";
import { lookups, options } from "@/lib/queries";
import type { Search } from "@/components/ui";

export default async function Bom({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  const s = await searchParams;
  const c = await ctx();
  const d = await c.db(async (q) => {
    const projects = await options.projects(q);
    const project = projects.find(([v]) => v === s.project) ?? projects[0];
    const pid = project?.[0] ?? null;
    return {
      projects,
      pid,
      rows: pid
        ? await q(
            `select b.*, sp.name as supplier, m.full_name as responsible from ims.bom_status b left join ims.suppliers sp on sp.id=b.supplier_id
         left join ims.members m on m.id=b.responsible_id where b.project_id=$1 and ($2='' or b.subsystem=$2) order by b.subsystem, b.priority, b.component_name limit 1000`,
            [pid, s.subsystem ?? ""],
          )
        : [],
      actual: pid
        ? (
            await q(
              "select coalesce(sum(mn.paid_paise),0) as v from ims.purchases p join ims.purchase_money mn on mn.purchase_id=p.id where p.project_id=$1",
              [pid],
            )
          )[0].v
        : 0,
      mine: pid
        ? (
            await q(
              "select 1 from ims.projects p where p.id=$1 and (p.lead_id=$2 or exists (select 1 from ims.project_members pm where pm.project_id=p.id and pm.member_id=$2))",
              [pid, c.me.id],
            )
          ).length > 0
        : false,
      look: await lookups(q),
      suppliers: await options.suppliers(q),
      members: await options.members(q),
      components: await options.components(q),
    };
  });
  const canEdit = c.can("bom.edit") || (d.mine && c.can("self.write"));
  const createFields: Field[] = [
    { name: "name", label: "Part name", required: true },
    { name: "url", label: "Product link", type: "url", full: true },
    { name: "est_unit_cost", label: "Estimated unit cost (₹)", type: "money" },
    {
      name: "required_qty",
      label: "Quantity required",
      type: "number",
      required: true,
    },
  ];
  const fields = (v: any = {}): Field[] => [
    {
      name: "subsystem",
      label: "Subsystem",
      value: v.subsystem,
      list: d.look.subsystems,
    },
    {
      name: "required_qty",
      label: "Required quantity",
      type: "number",
      required: true,
      value: v.required_qty,
    },
    {
      name: "est_unit_cost",
      label: "Estimated unit cost (₹)",
      type: "money",
      value: v.est_unit_cost_paise ? v.est_unit_cost_paise / 100 : "",
    },
    {
      name: "priority",
      label: "Priority",
      type: "select",
      value: v.priority ?? 2,
      options: [
        ["1", "High"],
        ["2", "Normal"],
        ["3", "Low"],
      ],
    },
    {
      name: "supplier_id",
      label: "Supplier",
      type: "select",
      options: d.suppliers,
      value: v.supplier_id,
    },
    {
      name: "responsible_id",
      label: "Responsible member",
      type: "select",
      options: d.members,
      value: v.responsible_id,
    },
    {
      name: "url",
      label: "Product link",
      type: "url",
      value: v.url,
      full: true,
    },
    { name: "notes", label: "Notes", value: v.notes, full: true },
  ];
  const estimated = d.rows.reduce(
    (t, r: any) => t + Math.round(r.required_qty * r.est_unit_cost_paise),
    0,
  );
  const completion = d.rows.length
    ? Math.round(
        (d.rows.reduce((t, r: any) => t + Number(r.fulfilment), 0) /
          d.rows.length) *
          100,
      )
    : 0;
  const short = d.rows.filter((r: any) => r.shortage_qty > 0);

  return (
    <>
      <PageHeader
        title='Bill of Materials'
        sub='Shortages account for stock, allocations and open orders'>
        {d.pid && (
          <>
            <a
              className='btn'
              href={`/api/export/bom?project=${d.pid}&format=csv`}>
              CSV
            </a>
            <a
              className='btn'
              href={`/api/export/bom?project=${d.pid}&format=xlsx`}>
              Excel
            </a>
            {canEdit && (
              <FormDialog
                label='Add line'
                className='btn btn-primary'
                title='Add BOM line'
                action='addBom'
                hidden={{ project_id: d.pid }}
                wide
                fields={createFields}
              />
            )}
          </>
        )}
      </PageHeader>
      {!d.pid ? (
        <Panel>
          <p className='p-4 text-muted'>
            Create a project first.{" "}
            <Link className='link' href='/projects'>
              Go to Projects
            </Link>
          </p>
        </Panel>
      ) : (
        <>
          <Panel>
            <form method='get' className='flex flex-wrap gap-2 p-2'>
              <select
                name='project'
                defaultValue={d.pid}
                className='input !w-auto'
                aria-label='Project'>
                {d.projects.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
              <select
                name='subsystem'
                defaultValue={s.subsystem ?? ""}
                className='input !w-auto'
                aria-label='Subsystem'>
                <option value=''>All subsystems</option>
                {d.look.subsystems.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
              <button className='btn'>Show</button>
            </form>
          </Panel>
          <Stats
            items={[
              {
                label: "BOM completion",
                value: `${completion}%`,
                note: "Average per line",
              },
              { label: "Lines", value: d.rows.length },
              {
                label: "Lines short",
                value: short.length,
                warn: short.length > 0,
              },
              { label: "Estimated cost", value: money(estimated) },
              {
                label: "Actual spend on project",
                value: money(d.actual),
                warn: estimated > 0 && d.actual > estimated,
              },
            ]}
          />
          <Panel title='Components'>
            <Table
              rows={d.rows}
              empty='This BOM is empty.'
              cols={[
                {
                  h: "",
                  cell: (r: any) =>
                    r.shortage_qty > 0 && (
                      <input
                        type='checkbox'
                        form='to-purchase'
                        name='bom'
                        value={r.id}
                        defaultChecked
                        aria-label={`Order ${r.component_name}`}
                      />
                    ),
                },
                {
                  h: "Part",
                  cell: (r: any) => (
                    <>
                      <Link
                        className='link'
                        href={`/inventory/${r.component_id}`}>
                        {r.component_name}
                      </Link>
                      <div className='text-[11px] text-muted'>
                        {r.part_id} · {r.category}
                        {r.specs ? ` · ${r.specs}` : ""}
                      </div>
                    </>
                  ),
                },
                { h: "Subsystem", cell: (r: any) => r.subsystem },
                {
                  h: "Priority",
                  cell: (r: any) => (
                    <Badge
                      value={
                        r.priority === 1
                          ? "rejected"
                          : r.priority === 2
                            ? "approved"
                            : "requested"
                      }
                      text={["High", "Normal", "Low"][r.priority - 1]}
                    />
                  ),
                },
                {
                  h: "Required",
                  num: true,
                  cell: (r: any) => qty(r.required_qty),
                },
                {
                  h: "Allocated",
                  num: true,
                  cell: (r: any) => qty(r.allocated_qty + r.consumed_qty),
                },
                {
                  h: "Free stock",
                  num: true,
                  cell: (r: any) => qty(r.qty_available),
                },
                {
                  h: "Ordered",
                  num: true,
                  cell: (r: any) => (
                    <>
                      {qty(r.ordered_qty)}
                      {r.requested_qty > 0 && (
                        <div className='text-[11px] text-muted'>
                          +{qty(r.requested_qty)} requested
                        </div>
                      )}
                    </>
                  ),
                },
                {
                  h: "Received",
                  num: true,
                  cell: (r: any) => qty(r.received_qty),
                },
                {
                  h: "To buy",
                  num: true,
                  cell: (r: any) => (
                    <b
                      className={
                        r.shortage_qty > 0
                          ? "text-red-600 dark:text-red-400"
                          : ""
                      }>
                      {qty(r.shortage_qty)}
                    </b>
                  ),
                },
                {
                  h: "Est. unit",
                  num: true,
                  cell: (r: any) => money(r.est_unit_cost_paise),
                },
                {
                  h: "Actual unit",
                  num: true,
                  cell: (r: any) =>
                    r.actual_unit_cost_paise === null
                      ? "—"
                      : money(r.actual_unit_cost_paise),
                },
                {
                  h: "Supplier",
                  cell: (r: any) => (
                    <>
                      {r.supplier ?? "—"}
                      {r.url && /^https?:\/\//.test(r.url) && (
                        <div>
                          <a
                            className='link text-[11px]'
                            href={r.url}
                            target='_blank'
                            rel='noreferrer'>
                            Product link
                          </a>
                        </div>
                      )}
                    </>
                  ),
                },
                { h: "Responsible", cell: (r: any) => r.responsible ?? "—" },
                {
                  h: "Notes",
                  cell: (r: any) => (
                    <div className='max-w-40 truncate' title={r.notes ?? ""}>
                      {r.notes ?? "—"}
                    </div>
                  ),
                },
                {
                  h: "",
                  hide: !canEdit,
                  cell: (r: any) => (
                    <span className='flex gap-1'>
                      <FormDialog
                        label='Edit'
                        title={`Edit ${r.component_name}`}
                        action='updateBom'
                        hidden={{ id: r.id }}
                        fields={fields(r)}
                        className='btn btn-sm'
                        wide
                      />
                      <ActionButton
                        action='deleteBom'
                        hidden={{ id: r.id }}
                        confirm='Remove this line from the BOM?'
                        className='btn btn-sm btn-danger'>
                        ✕
                      </ActionButton>
                    </span>
                  ),
                },
              ]}
            />
          </Panel>
          {short.length > 0 && c.can("self.write") && (
            <Panel title='Create a purchase request from shortages'>
              <ToPurchase pid={d.pid} suppliers={d.suppliers} />
            </Panel>
          )}
        </>
      )}
    </>
  );
}

function ToPurchase({
  pid,
  suppliers,
}: {
  pid: string;
  suppliers: [string, string][];
}) {
  return (
    <ActionForm
      id='to-purchase'
      action='bomToPurchase'
      hidden={{ project_id: pid }}
      submit='Create purchase request'
      className='p-3'>
      <p className='text-muted'>
        The ticked lines above are copied with their short quantity and
        estimated price.
      </p>
      <label className='field max-w-72'>
        <span>Supplier</span>
        <select className='input' name='supplier_id'>
          <option value=''>Decide later</option>
          {suppliers.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </label>
    </ActionForm>
  );
}
