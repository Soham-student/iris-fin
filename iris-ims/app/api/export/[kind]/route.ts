import { NextResponse, type NextRequest } from "next/server";
import { getVerifiedSession } from "@/lib/auth";
import { withUser, type Q } from "@/lib/db";
import { txnQuery, parties, type Txn } from "@/lib/queries";
import { toCsv, toXlsx } from "@/lib/sheet";
import { fmtDate, fmtDateTime, TXN_LABEL } from "@/lib/format";
import { statementPdf } from "@/lib/statement";

type Sheet = { head: string[]; rows: unknown[][] };
const rs = (paise: number | null) => (paise === null || paise === undefined ? "" : paise / 100);
const LIMIT = 50_000;

async function ledger(q: Q, search: Record<string, string>): Promise<Sheet> {
  const { sql, params } = txnQuery(search, LIMIT, 0);
  const rows = await q<Txn>(sql, params);
  return {
    head: ["Transaction ID", "Date and time (IST)", "Type", "From", "To", "Amount (INR)", "Purchase", "Project", "Claim", "Method", "Reference", "Description", "Verification", "Reversed", "Proof files"],
    rows: rows.map((t) => [t.txn_no, fmtDateTime(t.occurred_at), TXN_LABEL[t.type], ...parties(t), rs(t.amount_paise), t.po_no, t.project, t.claim_no, t.method, t.reference_no, t.description,
      t.status, t.reversed ? "yes" : t.reverses_id ? "reversal entry" : "", t.proofs.length]),
  };
}

const EXPORTS: Record<string, (q: Q, s: Record<string, string>) => Promise<Sheet>> = {
  ledger,
  async purchases(q) {
    const rows = await q(`select p.po_no, p.purchase_date, s.name as supplier, pr.name as project, p.status, p.invoice_no, p.total_paise, m.paid_paise, m.reimbursed_paise,
      (select string_agg(i.qty::float || ' x ' || i.name, '; ') from ims.purchase_items i where i.purchase_id=p.id) as items
      from ims.purchases p join ims.purchase_money m on m.purchase_id=p.id left join ims.suppliers s on s.id=p.supplier_id left join ims.projects pr on pr.id=p.project_id order by length(p.po_no), p.po_no limit ${LIMIT}`);
    return { head: ["Purchase ID", "Date", "Supplier", "Project", "Status", "Invoice", "Total (INR)", "Paid (INR)", "Reimbursed (INR)", "Items"],
      rows: rows.map((r) => [r.po_no, fmtDate(r.purchase_date), r.supplier, r.project, r.status, r.invoice_no, rs(r.total_paise), rs(r.paid_paise), rs(r.reimbursed_paise), r.items]) };
  },
  async members(q) {
    const rows = await q(`select m.code, m.full_name, p.email, p.phone, p.roll_no, d.name as dept, m.year_of_study, m.status, t.contributed, t.returned, t.outstanding, t.deposit
      from ims.members m left join ims.member_private p on p.member_id=m.id left join ims.lookups d on d.id=m.department_id left join lateral ims.member_totals(m.id) t on true order by length(m.code), m.code limit ${LIMIT}`);
    return { head: ["Member ID", "Name", "Email", "Phone", "Roll number", "Department", "Year", "Status", "Contributed (INR)", "Returned (INR)", "Outstanding (INR)", "Fund deposit (INR)"],
      rows: rows.map((r) => [r.code, r.full_name, r.email, r.phone, r.roll_no, r.dept, r.year_of_study, r.status, rs(r.contributed), rs(r.returned), rs(r.outstanding), rs(r.deposit)]) };
  },
  async inventory(q) {
    const rows = await q(`select * from ims.components order by length(part_id), part_id limit ${LIMIT}`);
    return { head: ["Part ID", "Name", "Category", "Specifications", "Unit", "Total", "Available", "Allocated", "Damaged", "Borrowed", "Minimum", "Unit cost (INR)", "Location"],
      rows: rows.map((r) => [r.part_id, r.name, r.category, r.specs, r.unit, r.qty_total, r.qty_available, r.qty_allocated, r.qty_damaged, r.qty_borrowed, r.min_stock, rs(r.unit_cost_paise), r.location]) };
  },
  async bom(q, s) {
    const rows = await q(`select b.*, p.name as project from ims.bom_status b join ims.projects p on p.id=b.project_id where b.project_id::text=$1 order by b.subsystem, b.component_name`, [s.project ?? ""]);
    return { head: ["project", "part_id", "part_name", "specs", "category", "subsystem", "required_qty", "allocated_qty", "free_stock", "ordered_qty", "received_qty", "shortage_qty", "est_unit_cost", "actual_unit_cost", "priority", "link", "notes"],
      rows: rows.map((r) => [r.project, r.part_id, r.component_name, r.specs, r.category, r.subsystem, r.required_qty, r.allocated_qty, r.qty_available, r.ordered_qty, r.received_qty, r.shortage_qty, rs(r.est_unit_cost_paise), rs(r.actual_unit_cost_paise), r.priority, r.url, r.notes]) };
  },
};

const file = (body: string | Buffer, name: string, type: string) =>
  new NextResponse(body as any, { headers: { "Content-Type": type, "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" } });

export async function GET(request: NextRequest, { params }: { params: Promise<{ kind: string }> }) {
  const session = await getVerifiedSession();
  if (!session) return new NextResponse("Sign in first", { status: 401 });
  const { kind } = await params;
  const search = Object.fromEntries(request.nextUrl.searchParams);
  const format = search.format ?? "csv";
  const stamp = new Date().toISOString().slice(0, 10);

  if (kind === "statement") {
    const id = search.member;
    if (!/^[0-9a-f-]{36}$/i.test(id ?? "")) return new NextResponse("Not found", { status: 404 });
    if (id !== session.me.id && !session.can("finance.view")) return new NextResponse("Not allowed", { status: 403 });
    const data = await withUser(session.uid, async (q) => {
      const [member] = await q("select full_name, code from ims.members where id=$1", [id]);
      if (!member) return null;
      const { sql, params } = txnQuery({ member: id, sort: "date_asc" }, 5000, 0);
      return { member, totals: (await q("select * from ims.member_totals($1)", [id]))[0], txns: await q<Txn>(sql, params),
        org: (await q("select org_name from ims.settings"))[0].org_name, sheet: format === "pdf" ? null : await ledger(q, { member: id, sort: "date_asc" }) };
    });
    if (!data?.totals) return new NextResponse("Not found", { status: 404 });
    const name = `statement-${data.member.code}-${stamp}`;
    if (format === "pdf") return file(await statementPdf(data.org, data.member, data.totals, data.txns), `${name}.pdf`, "application/pdf");
    return file(toCsv(data.sheet!.head, data.sheet!.rows), `${name}.csv`, "text/csv; charset=utf-8");
  }

  if (!Object.hasOwn(EXPORTS, kind)) return new NextResponse("Not found", { status: 404 });
  const sheet = await withUser(session.uid, (q) => EXPORTS[kind](q, search)); // row level security limits what is exported
  const name = `iris-${kind}-${stamp}`;
  if (format === "xlsx") return file(await toXlsx(sheet.head, sheet.rows, kind), `${name}.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  return file(toCsv(sheet.head, sheet.rows), `${name}.csv`, "text/csv; charset=utf-8");
}
