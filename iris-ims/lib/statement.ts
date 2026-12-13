import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { fmtDate, fmtDateTime, money, TXN_LABEL } from "./format";
import { parties, type Txn } from "./queries";

// The built-in PDF fonts have no rupee sign and only cover Latin characters.
const ascii = (s: string) => s.replace(/₹/g, "Rs.").replace(/[→]/g, "->").replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
const cash = (v: number) => ascii(money(v));

export async function statementPdf(org: string, member: { full_name: string; code: string }, totals: any, txns: Txn[]) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage([842, 595]), y = 555;
  const text = (s: string, x: number, size = 8, f: PDFFont = font, max = 400) => {
    let out = ascii(s);
    while (out.length > 1 && f.widthOfTextAtSize(out, size) > max) out = out.slice(0, -1);
    page.drawText(out, { x, y, size, font: f, color: rgb(0.1, 0.1, 0.1) });
  };
  const cols = [["Date", 40, 80], ["Transaction", 122, 90], ["Type", 214, 130], ["From -> To", 346, 150], ["Purchase", 498, 70], ["Status", 570, 55], ["Proof", 627, 90]] as const;
  const header = () => {
    cols.forEach(([h, x, w]) => text(h, x, 8, bold, w)); text("Amount", 730, 8, bold);
    y -= 6; page.drawLine({ start: { x: 40, y }, end: { x: 802, y }, thickness: 0.5 }); y -= 12;
  };

  text(`${org} - Statement of account`, 40, 14, bold); y -= 18;
  text(`${member.full_name} (${member.code})`, 40, 10, bold); text(`Generated ${fmtDate(new Date())}`, 690); y -= 18;
  text(`Personal advances: ${cash(totals.contributed)}    Received back: ${cash(totals.returned)}    Still owed: ${cash(totals.outstanding)}    Fund deposit: ${cash(totals.deposit)}    Fund contribution pending: ${cash(totals.pending_contribution)}`, 40, 9, font, 760);
  y -= 22; header();
  for (const t of txns) {
    if (y < 45) { page = pdf.addPage([842, 595]); y = 555; header(); }
    const values = [fmtDateTime(t.occurred_at), t.txn_no, TXN_LABEL[t.type], parties(t).join(" -> "), t.po_no ?? "-", t.reversed ? "reversed" : t.status, t.proofs.length ? `${t.proofs.length} file(s)` : "Not attached"];
    values.forEach((v, i) => text(v, cols[i][1], 8, font, cols[i][2]));
    text(cash(t.amount_paise), 730); y -= 13;
    if (t.description) { text(t.description, 214, 7, font, 500); y -= 11; }
  }
  if (!txns.length) text("No transactions.", 40, 9);
  return Buffer.from(await pdf.save());
}
