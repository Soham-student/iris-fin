import { notFound } from "next/navigation";
import { ctx } from "@/lib/auth";
import { PageHeader, Panel } from "@/components/ui";
import { PurchaseEditor } from "@/components/purchase-editor";
import { editorData } from "../../editor-data";

export default async function EditPurchase({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const c = await ctx();
  const d = await c.db(async (q) => {
    const [p] = await q("select * from ims.purchases where id::text=$1", [id]);
    if (!p) return null;
    const items = await q(
      "select * from ims.purchase_items where purchase_id=$1 order by name",
      [p.id],
    );
    return { p, items, ...(await editorData(q, p)) };
  });
  if (!d) notFound();
  const subtotalPaise = d.items.reduce(
    (sum: number, item: any) =>
      sum + Math.round(Number(item.qty) * Number(item.unit_price_paise)),
    0,
  );
  const gstPercent =
    subtotalPaise > 0 ? (Number(d.p.gst_paise) / subtotalPaise) * 100 : 0;
  const halfRate = Number((gstPercent / 2).toFixed(4)).toString();
  const rupees = (v: number) => (v ? String(v / 100) : "0");
  return (
    <>
      <PageHeader title={`Edit ${d.p.po_no}`} />
      <Panel>
        <div className='p-3'>
          <PurchaseEditor
            id={d.p.id}
            header={d.header}
            components={d.components}
            extras={{
              cgst: halfRate,
              sgst: halfRate,
              shipping: rupees(d.p.shipping_paise),
              discount: rupees(d.p.discount_paise),
            }}
            items={d.items.map((i: any) => ({
              id: i.id,
              name: i.name,
              qty: String(i.qty),
              price: String(i.unit_price_paise / 100),
              url: i.url ?? "",
              component_id: i.component_id,
              bom_entry_id: i.bom_entry_id,
            }))}
          />
        </div>
      </Panel>
    </>
  );
}
