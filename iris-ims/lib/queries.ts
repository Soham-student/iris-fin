import type { Q } from "./db";
import { PAGE_SIZE, pageNo, type Search } from "@/components/ui";

export type Opt = [string, string];
const pairs = (rows: { id: string; label: string }[]): Opt[] =>
  rows.map((r) => [r.id, r.label]);
const list = (q: Q, sql: string) =>
  q<{ id: string; label: string }>(sql).then(pairs);

export const options = {
  members: (q: Q) =>
    list(
      q,
      "select id, full_name as label from ims.members where status='active' order by full_name limit 2000",
    ),
  suppliers: (q: Q) =>
    list(q, "select id, name as label from ims.suppliers order by name"),
  projects: (q: Q) =>
    list(q, "select id, name as label from ims.projects order by name"),
  funds: (q: Q) =>
    list(
      q,
      "select id, name as label from ims.funds where is_active order by name",
    ),
  purchases: (q: Q) =>
    list(
      q,
      `select id, po_no || ' · ₹' || trim(to_char(total_paise/100.0,'FM999999990.00')) || coalesce(' · ' || (select name from ims.suppliers s where s.id=supplier_id),'') as label
    from ims.purchases where status<>'cancelled' order by created_at desc limit 500`,
    ),
  claims: (q: Q) =>
    list(
      q,
      "select id, claim_no || ' · ' || replace(stage,'_',' ') as label from ims.claims where stage<>'rejected' order by created_at desc limit 200",
    ),
  components: (q: Q) =>
    list(
      q,
      "select id, part_id || ' · ' || name as label from ims.components order by name limit 2000",
    ),
};

export async function lookups(q: Q) {
  const rows = await q<{
    id: string;
    kind: string;
    name: string;
    parent: string | null;
  }>(
    "select l.id, l.kind, l.name, p.name as parent from ims.lookups l left join ims.lookups p on p.id=l.parent_id order by l.kind, coalesce(p.name,l.name), p.name nulls first, l.name",
  );
  const names = (kind: string) =>
    rows.filter((r) => r.kind === kind).map((r) => r.name);
  return {
    rows,
    departments: rows
      .filter((r) => r.kind === "department")
      .map((r): Opt => [r.id, r.parent ? `${r.parent} › ${r.name}` : r.name]),
    categories: names("component_category"),
    subsystems: names("subsystem"),
    projectCategories: names("project_category"),
    locations: names("location"),
    units: names("unit"),
    batches: names("batch"),
    methods: names("payment_method"),
  };
}

export type Txn = {
  id: string;
  txn_no: string;
  occurred_at: string;
  type: string;
  amount_paise: number;
  status: string;
  reversed: boolean;
  reverses_id: string | null;
  method: string | null;
  reference_no: string | null;
  description: string | null;
  counterparty: string | null;
  sender: string | null;
  receiver: string | null;
  same_party: boolean | null;
  fund: string | null;
  po_no: string | null;
  purchase_id: string | null;
  project: string | null;
  claim_no: string | null;
  claim_id: string | null;
  proofs: { id: string; file_name: string; mime: string }[];
  total: number;
};

export type Reimbursement = {
  id: string;
  po_no: string;
  purchase_date: string;
  items: string | null;
  project: string | null;
  member_id: string;
  member: string;
  paid: number;
  returned: number;
  due: number;
  pending: boolean;
  rejected: boolean;
  reject_reason: string | null;
  review_id: string | null;
  claim_stage: string | null;
  total: number;
};

/** One row per person and purchase: what they paid, what came back, and where it is. Row level security limits
 *  members to their own rows. */
export const reimbursements = (
  q: Q,
  opt: { member?: string; purchase?: string; view?: string; limit?: number; offset?: number } = {},
) =>
  q<Reimbursement>(
    `with share as (
       select x.purchase_id, x.member_id,
         coalesce(sum(x.amount_paise) filter (where x.active and x.kind='contrib'),0) as paid,
         coalesce(sum(x.amount_paise) filter (where x.active and x.kind='returned'),0) as returned,
         coalesce(sum(x.amount_paise) filter (where x.active and x.kind='claim'),0) as due,
         bool_or(t.status='pending') as pending, bool_or(t.status='rejected') as rejected,
         (array_agg(t.reject_reason order by t.created_at desc) filter (where t.status='rejected'))[1] as reject_reason,
         coalesce((array_agg(t.id order by t.created_at) filter (where t.status='pending'))[1], (array_agg(t.id order by t.created_at desc))[1]) as review_id
       from ims.postings x join ims.transactions t on t.id=x.txn_id
       where x.purchase_id is not null and x.member_id is not null
         and ($1::uuid is null or x.member_id=$1) and ($2::uuid is null or x.purchase_id=$2)
       group by 1,2)
     select p.id, p.po_no, p.purchase_date, pr.name as project, m.full_name as member, s.*, count(*) over() as total,
       (select string_agg(i.name, ', ' order by i.name) from ims.purchase_items i where i.purchase_id=p.id) as items,
       (select c.stage from ims.claim_purchases cp join ims.claims c on c.id=cp.claim_id
         where cp.purchase_id=p.id and c.stage<>'rejected' order by c.created_at desc limit 1) as claim_stage
     from share s join ims.purchases p on p.id=s.purchase_id join ims.members m on m.id=s.member_id left join ims.projects pr on pr.id=p.project_id
     where case $3 when 'check' then s.pending when 'open' then s.due>0 when 'paid' then s.due<=0 and s.returned>0 else true end
     order by p.purchase_date desc, length(p.po_no) desc, p.po_no desc, m.full_name limit $4 offset $5`,
    [opt.member ?? null, opt.purchase ?? null, opt.view ?? "", opt.limit ?? PAGE_SIZE, opt.offset ?? 0],
  );

const TXN_COLUMNS = `t.id, t.txn_no, t.occurred_at, t.type, t.amount_paise, t.status, t.reversed, t.reverses_id, t.method, t.reference_no, t.description, t.counterparty,
    s.full_name as sender, r.full_name as receiver, t.sender_id = t.receiver_id as same_party, f.name as fund, p.po_no, t.purchase_id, pr.name as project, c.claim_no, t.claim_id,
    coalesce((select json_agg(json_build_object('id',d.id,'file_name',d.file_name,'mime',d.mime) order by d.created_at)
              from ims.document_links l join ims.documents d on d.id=l.document_id where l.transaction_id=t.id), '[]') as proofs`;
const TXN_JOINS = `
  left join ims.members s on s.id=t.sender_id left join ims.members r on r.id=t.receiver_id left join ims.funds f on f.id=t.fund_id
  left join ims.purchases p on p.id=t.purchase_id left join ims.projects pr on pr.id=t.project_id left join ims.claims c on c.id=t.claim_id`;
export const TXN_SELECT = `select ${TXN_COLUMNS} from ims.transactions t ${TXN_JOINS}`;

const SORTS: Record<string, string> = {
  date_desc: "t.occurred_at desc, t.id",
  date_asc: "t.occurred_at, t.id",
  amount_desc: "t.amount_paise desc, t.id",
  amount_asc: "t.amount_paise, t.id",
};
const uuid = (v?: string) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : undefined);
/** A real calendar date, or undefined. Anything else in the address would make the database query fail. */
export const day = (v?: string) =>
  v && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00Z`).getUTCDate() === Number(v.slice(8))
    ? v
    : undefined;

/** Server-side search, filtering, sorting and pagination for the ledger. */
export function txnQuery(
  s: Search,
  limit = PAGE_SIZE,
  offset = (pageNo(s) - 1) * PAGE_SIZE,
) {
  const where: string[] = [],
    params: unknown[] = [];
  const add = (sql: string, v: unknown) => {
    params.push(v);
    where.push(sql.replaceAll("?", `$${params.length}`));
  };
  if (s.q)
    add(
      "(t.txn_no ilike ? or t.reference_no ilike ? or t.description ilike ? or t.counterparty ilike ? or s.full_name ilike ? or r.full_name ilike ? or p.po_no ilike ?)",
      `%${s.q}%`,
    );
  if (s.type) add("t.type = ?", s.type);
  if (s.status) add("t.status = ?", s.status);
  if (uuid(s.member)) add("(t.sender_id = ? or t.receiver_id = ?)", s.member);
  if (uuid(s.project)) add("t.project_id = ?", s.project);
  if (uuid(s.purchase)) add("t.purchase_id = ?", s.purchase);
  if (uuid(s.claim)) add("t.claim_id = ?", s.claim);
  if (day(s.from))
    add("(t.occurred_at at time zone 'Asia/Kolkata')::date >= ?::date", s.from);
  if (day(s.to))
    add("(t.occurred_at at time zone 'Asia/Kolkata')::date <= ?::date", s.to);
  if (s.reimb === "reimbursed")
    where.push(
      "t.purchase_id is not null and exists (select 1 from ims.purchase_money pm where pm.purchase_id=t.purchase_id and pm.reimbursed_paise>0)",
    );
  else if (s.reimb === "not_reimbursed")
    where.push(
      "t.purchase_id is not null and not exists (select 1 from ims.purchase_money pm where pm.purchase_id=t.purchase_id and pm.reimbursed_paise>0)",
    );
  const order = SORTS[s.sort ?? ""] ?? SORTS.date_desc;
  // Pick the page of ids (and count the matches) first, so names and proofs are only looked up for the rows shown.
  const names = s.q
    ? "left join ims.members s on s.id=t.sender_id left join ims.members r on r.id=t.receiver_id left join ims.purchases p on p.id=t.purchase_id"
    : "";
  const sql = `with page as (
      select t.id, count(*) over() as total from ims.transactions t ${names} ${where.length ? "where " + where.join(" and ") : ""}
      order by ${order} limit ${Number(limit)} offset ${Number(offset)})
    select ${TXN_COLUMNS}, page.total from page join ims.transactions t on t.id=page.id ${TXN_JOINS} order by ${order}`;
  return { sql, params };
}

export function parties(t: Txn): [string, string] {
  const who = (v: string | null) => v ?? "—";
  switch (t.type) {
    case "advance":
      return [who(t.sender), t.counterparty ?? "Supplier"];
    case "member_transfer":
      return [who(t.sender), who(t.receiver)];
    case "fund_deposit":
      return [who(t.sender), who(t.fund)];
    case "fund_purchase":
      return [who(t.fund), t.counterparty ?? "Supplier"];
    case "college_receipt":
      return ["College", who(t.receiver)];
    // the person holding college money can be one of those owed: they keep their own share
    case "repayment":
      return [
        t.fund ?? (t.same_party ? "College money" : (t.sender ?? "IRIS")),
        who(t.receiver),
      ];
    case "fund_restore":
      return [t.sender ?? "College money", who(t.fund)];
    case "supplier_refund":
      return [t.counterparty ?? "Supplier", t.receiver ?? who(t.fund)];
    case "fund_withdrawal":
      return [who(t.fund), who(t.receiver)];
    default:
      return ["—", t.receiver ?? who(t.fund)];
  }
}
