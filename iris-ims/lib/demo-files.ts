import { createHash, randomUUID } from "node:crypto";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { withUser } from "./db";
import { adminClient, BUCKET } from "./supabase";

/** Placeholder attachments for the demo data. They are labelled so nobody can mistake them for real records. */
export async function demoFiles(uid: string) {
  const plan = await withUser(uid, (q) => q(`
    select 'purchase' as entity, p.id as entity_id, 'invoice' as category, p.po_no as label from ims.purchases p where p.is_demo and p.po_no in (
      select po_no from ims.purchases where invoice_no is not null order by po_no limit 4)
    union all
    select 'transaction', t.id, 'payment_proof', t.txn_no || ' screenshot ' || n from ims.transactions t cross join generate_series(1,2) n
      where t.reference_no in ('DEMO-PO1-1')
    union all
    select 'transaction', t.id, 'payment_proof', t.txn_no || ' screenshot' from ims.transactions t where t.reference_no in ('DEMO-PO1-2','DEMO-PO3-A','DEMO-TR-1')`));
  const storage = adminClient().storage.from(BUCKET);
  for (const item of plan) {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([420, 300]);
    const font = await pdf.embedFont(StandardFonts.HelveticaBold);
    page.drawText("DEMONSTRATION PLACEHOLDER", { x: 40, y: 200, size: 18, font, color: rgb(0.4, 0.27, 0.85) });
    page.drawText("Not a real invoice or payment record.", { x: 40, y: 170, size: 11, font });
    page.drawText(`${item.category.replace("_", " ")} for ${item.label}`, { x: 40, y: 140, size: 11, font });
    const bytes = Buffer.from(await pdf.save());
    const path = `${uid}/${randomUUID()}.pdf`;
    const { error } = await storage.upload(path, bytes, { contentType: "application/pdf" });
    if (error) throw new Error(error.message);
    await withUser(uid, (q) => q("select ims.add_document($1)", [JSON.stringify({
      entity: item.entity, entity_id: item.entity_id, category: item.category, path, mime: "application/pdf",
      file_name: `DEMO ${item.label}.pdf`, size_bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"),
    })]));
  }
}
