import { redirect } from "next/navigation";
import { ctx } from "@/lib/auth";
import { PageHeader, Panel } from "@/components/ui";
import { PurchaseEditor } from "@/components/purchase-editor";
import { editorData } from "../editor-data";
import { options } from "@/lib/queries";

export default async function NewPurchase() {
  const c = await ctx();
  if (!c.canRequest()) redirect("/purchases");
  const d = await c.db(async (q) => ({
    ...(await editorData(q, {}, c.can("purchases.manage") || c.can("finance.manage"))),
    members: await options.members(q),
  }));
  return (
    <>
      <PageHeader
        title='New purchase request'
        sub='The purchase ID is assigned automatically'
      />
      <Panel>
        <div className='p-4'>
          <PurchaseEditor
            header={d.header}
            components={d.components}
            members={d.members}
            extras={{ cgst: "", sgst: "", shipping: "0", discount: "0" }}
          />
        </div>
      </Panel>
    </>
  );
}
