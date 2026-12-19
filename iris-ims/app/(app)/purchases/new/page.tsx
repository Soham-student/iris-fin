import { redirect } from "next/navigation";
import { ctx } from "@/lib/auth";
import { PageHeader, Panel } from "@/components/ui";
import { PurchaseEditor } from "@/components/purchase-editor";
import { editorData } from "../editor-data";

export default async function NewPurchase() {
  const c = await ctx();
  if (!c.canRequest()) redirect("/purchases");
  const d = await c.db((q) =>
    editorData(q, {}, c.can("purchases.manage") || c.can("finance.manage")),
  );
  return (
    <>
      <PageHeader
        title='New purchase request'
        sub='The purchase ID is assigned automatically'
      />
      <Panel>
        <div className='p-3'>
          <PurchaseEditor
            header={d.header}
            components={d.components}
            extras={{ cgst: "", sgst: "", shipping: "0", discount: "0" }}
          />
        </div>
      </Panel>
    </>
  );
}
