import { createHash } from "node:crypto";
import type { Q } from "./db";
import { toPaise } from "./format";
import { parseDate } from "./sheet";
import { friendly } from "./errors";

const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 24);
const need = (r: Record<string, string>, k: string) => { if (!r[k]) throw new Error(`Column "${k}" is empty.`); return r[k]; };
const json = (v: unknown) => JSON.stringify(v);

export const IMPORT_COLUMNS: Record<string, string> = {
  members: "full_name, email, phone, roll_no, department, year, club_title, batch, joined_on",
  components: "name, category, specs, unit, unit_cost, location, min_stock, opening_qty, is_tool",
  purchases: "ref, date, supplier, invoice_no, project, item, qty, unit_price, paid_by, paid_amount, payment_date, reference_no",
  deposits: "member, fund, amount, date, method, reference_no",
  opening_balances: "member, fund, amount, as_of",
  bom: "project, part_name, part_id, subsystem, required_qty, est_unit_cost, priority, supplier, link, notes",
};

async function lookup(q: Q, sql: string, value: string, what: string): Promise<string> {
  const [row] = await q(sql, [value.trim()]);
  if (!row) throw new Error(`${what} "${value}" was not found.`);
  return row.id;
}
const member = (q: Q, v: string) => lookup(q, "select m.id from ims.members m left join ims.member_private p on p.member_id=m.id where lower(p.email)=lower($1) or lower(m.code)=lower($1)", v, "Member");
const fund = (q: Q, v: string) => lookup(q, "select id from ims.funds where lower(name)=lower($1)", v, "Fund");
const project = (q: Q, v: string) => lookup(q, "select id from ims.projects where lower(code)=lower($1) or lower(name)=lower($1)", v, "Project");
async function supplier(q: Q, name: string) {
  if (!name) return null;
  const [found] = await q("select id from ims.suppliers where lower(name)=lower($1)", [name]);
  return found?.id ?? (await q("insert into ims.suppliers(name) values ($1) returning id", [name]))[0].id;
}

type Result = { added: number; skipped: number; errors: string[] };

/** Each row (or purchase) is its own savepoint, so one bad line never blocks the rest. */
export async function runImport(q: Q, kind: string, rows: Record<string, string>[]): Promise<Result> {
  const out: Result = { added: 0, skipped: 0, errors: [] };
  const attempt = async (label: string, fn: () => Promise<boolean>) => {
    await q("savepoint row");
    try {
      (await fn()) ? out.added++ : out.skipped++;
      await q("release savepoint row");
    } catch (e: any) {
      await q("rollback to savepoint row");
      // a repeated payment reference or invoice means "already imported"
      if (["txn_reference_once", "purchases_invoice_once"].includes(e.constraint)) out.skipped++;
      else out.errors.push(`${label}: ${friendly(e)}`);
    }
  };

  if (kind === "purchases") {
    const groups = new Map<string, Record<string, string>[]>();
    rows.forEach((r, i) => { const k = r.ref || `row-${i + 2}`; groups.set(k, [...(groups.get(k) ?? []), r]); });
    for (const [ref, lines] of groups) {
      await attempt(`Purchase ${ref}`, async () => {
        const head = lines[0], key = `import:po:${ref}`;
        const [existing] = await q("select id from ims.purchases where idempotency_key=$1", [key]);
        let po = existing?.id as string | undefined;
        if (!po) {
          const items = lines.filter((l) => l.item).map((l) => ({ name: l.item, qty: Number(l.qty || 1), unit_price_paise: toPaise(need(l, "unit_price")) }));
          const [r] = await q("select ims.save_purchase($1) as id", [json({
            idempotency_key: key, is_historical: true, purchase_date: parseDate(need(head, "date")), supplier_id: await supplier(q, head.supplier),
            invoice_no: head.invoice_no, project_id: head.project ? await project(q, head.project) : null, items, notes: `Imported (ref ${ref})`,
          })]);
          po = r.id;
        }
        let posted = 0;
        for (const l of lines.filter((x) => x.paid_by)) {
          const date = parseDate(l.payment_date || head.date);
          const pkey = `import:pay:${ref}:${hash([l.paid_by.toLowerCase(), l.paid_amount, date, l.reference_no])}`;
          const [seen] = await q("select 1 from ims.transactions where idempotency_key=$1", [pkey]);
          if (seen) continue;
          await q("select ims.post_txn($1)", [json({
            type: "advance", sender_id: await member(q, l.paid_by), purchase_id: po, amount_paise: toPaise(need(l, "paid_amount")),
            occurred_at: `${date}T12:00:00+05:30`, reference_no: l.reference_no, is_historical: true, idempotency_key: pkey,
          })]);
          posted++;
        }
        return !existing || posted > 0;
      });
    }
    return out;
  }

  for (const [i, r] of rows.entries()) {
    await attempt(`Row ${i + 2}`, async () => {
      if (kind === "members") {
        const name = need(r, "full_name");
        const [dupe] = await q(
          "select 1 from ims.members m left join ims.member_private p on p.member_id=m.id where lower(p.email)=lower(nullif($1,'')) or lower(p.roll_no)=lower(nullif($2,'')) or lower(m.full_name)=lower($3)",
          [r.email || "", r.roll_no || "", name]);
        if (dupe) return false;
        const dept = r.department ? await lookup(q, "select id from ims.lookups where kind='department' and lower(name)=lower($1)", r.department, "Department") : null;
        const [m] = await q("insert into ims.members(full_name,department_id,year_of_study,club_title,batch,joined_on) values ($1,$2,$3,$4,$5,$6) returning id",
          [name, dept, r.year ? Number(r.year) : null, r.club_title || null, r.batch || null, r.joined_on ? parseDate(r.joined_on) : null]);
        await q("insert into ims.member_private(member_id,email,phone,roll_no) values ($1,$2,$3,$4)", [m.id, r.email?.toLowerCase() || null, r.phone || null, r.roll_no || null]);
        return true;
      }
      if (kind === "components") {
        const name = need(r, "name");
        const [dupe] = await q("select 1 from ims.components where lower(name)=lower($1)", [name]);
        if (dupe) return false;
        const [c] = await q("insert into ims.components(name,category,specs,unit,unit_cost_paise,location,min_stock,is_tool) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id",
          [name, r.category || "Miscellaneous", r.specs || null, r.unit || "pcs", r.unit_cost ? toPaise(r.unit_cost) : 0, r.location || null, Number(r.min_stock || 0), /^(yes|true|1)$/i.test(r.is_tool || "")]);
        if (Number(r.opening_qty) > 0) await q("select ims.move_stock($1)", [json({ component_id: c.id, type: "stock_in", qty: Number(r.opening_qty), note: "Opening balance (import)" })]);
        return true;
      }
      if (kind === "deposits") {
        const date = parseDate(need(r, "date"));
        const key = `import:dep:${hash([r.member, r.fund, r.amount, date, r.reference_no])}`;
        const [seen] = await q("select 1 from ims.transactions where idempotency_key=$1", [key]);
        if (seen) return false;
        await q("select ims.post_txn($1)", [json({ type: "fund_deposit", sender_id: await member(q, need(r, "member")), fund_id: await fund(q, need(r, "fund")),
          amount_paise: toPaise(need(r, "amount")), occurred_at: `${date}T12:00:00+05:30`, method: r.method, reference_no: r.reference_no, is_historical: true, idempotency_key: key })]);
        return true;
      }
      if (kind === "opening_balances") {
        const who = r.member ? await member(q, r.member) : null, pot = r.fund ? await fund(q, r.fund) : null;
        const paise = toPaise(need(r, "amount")), at = `${parseDate(need(r, "as_of"))}T00:00:00+05:30`;
        const [seen] = await q(
          `select 1 from ims.transactions where type='opening_balance' and not reversed and reverses_id is null and status<>'rejected'
             and receiver_id is not distinct from $1 and fund_id is not distinct from $2 and amount_paise=$3 and occurred_at=$4`, [who, pot, paise, at]);
        if (seen) return false;
        await q("select ims.post_txn($1)", [json({ type: "opening_balance", receiver_id: who, fund_id: pot, amount_paise: paise, occurred_at: at, is_historical: true, description: "Opening balance (import)" })]);
        return true;
      }
      if (kind === "bom") {
        const pid = await project(q, need(r, "project"));
        const component = r.part_id ? await lookup(q, "select id from ims.components where lower(part_id)=lower($1)", r.part_id, "Part") : null;
        const [dupe] = await q("select 1 from ims.bom_entries b join ims.components c on c.id=b.component_id where b.project_id=$1 and (c.id=$2 or lower(c.name)=lower($3))", [pid, component, r.part_name || ""]);
        if (dupe) return false;
        await q("select ims.add_bom_entry($1)", [json({ project_id: pid, component_id: component, name: r.part_name, subsystem: r.subsystem, required_qty: Number(need(r, "required_qty")),
          est_unit_cost_paise: r.est_unit_cost ? toPaise(r.est_unit_cost) : 0, priority: Number(r.priority || 2), supplier_id: await supplier(q, r.supplier), url: r.link, notes: r.notes })]);
        return true;
      }
      throw new Error("Unknown import type.");
    });
  }
  return out;
}
