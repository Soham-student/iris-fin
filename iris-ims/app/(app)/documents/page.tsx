import Link from "next/link";
import { ctx } from "@/lib/auth";
import { PageHeader, Panel, Table, Pager, Stats, pageNo, PAGE_SIZE, type Search } from "@/components/ui";
import { SearchBox, ActionButton } from "@/components/form";
import { Preview } from "@/components/attachments";
import { DocUpload } from "@/components/doc-upload";
import { fmtDate, nice } from "@/lib/format";
import { options, txnQuery, type Txn, type Opt } from "@/lib/queries";

const CATEGORIES: [string, string][] = [["invoice", "Purchase invoices"], ["payment_proof", "Payment screenshots"], ["quotation", "Supplier quotations"],
  ["reimbursement", "College reimbursement documents"], ["bom", "BOM files"], ["datasheet", "Technical datasheets"], ["project", "Project documentation"], ["photo", "Photos"], ["other", "Other"]];
const size = (b: number) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const PATH: Record<string, string> = { member: "members", purchase: "purchases", transaction: "ledger", claim: "reimbursements", project: "projects", component: "inventory" };

export default async function Documents({ searchParams }: { searchParams: Promise<Search> }) {
  const s = await searchParams;
  const c = await ctx();
  const d = await c.db(async (q) => {
    const { sql, params } = txnQuery({}, 100, 0);
    return {
      rows: await q(
        `with page as (
           select d.id, count(*) over() as total from ims.documents d
           where ($1='' or d.file_name ilike '%'||$1||'%') and ($2='' or d.category=$2)
           order by d.created_at desc, d.id limit ${PAGE_SIZE} offset $3)
         select d.id, d.file_name, d.mime, d.size_bytes, d.category, d.created_at, m.full_name as by, page.total,
           (select json_agg(x) from (
              select l.id as link_id,
                case when l.member_id is not null then 'member' when l.purchase_id is not null then 'purchase' when l.transaction_id is not null then 'transaction'
                     when l.claim_id is not null then 'claim' when l.project_id is not null then 'project' else 'component' end as entity,
                coalesce(l.member_id, l.purchase_id, l.transaction_id, l.claim_id, l.project_id, l.component_id) as id,
                coalesce(mm.full_name, po.po_no, t.txn_no, cl.claim_no, pr.name, co.name, 'record') as label
              from ims.document_links l left join ims.members mm on mm.id=l.member_id left join ims.purchases po on po.id=l.purchase_id
              left join ims.transactions t on t.id=l.transaction_id left join ims.claims cl on cl.id=l.claim_id
              left join ims.projects pr on pr.id=l.project_id left join ims.components co on co.id=l.component_id
              where l.document_id=d.id) x) as links
         from page join ims.documents d on d.id=page.id left join ims.members m on m.id=d.uploaded_by
         order by d.created_at desc, d.id`, [s.q ?? "", s.category ?? "", (pageNo(s) - 1) * PAGE_SIZE]),
      usage: (await q("select count(*) as files, coalesce(sum(size_bytes),0) as bytes from ims.documents"))[0],
      targets: {
        purchase: await options.purchases(q), transaction: (await q<Txn>(sql, params)).map((t): Opt => [t.id, `${t.txn_no} · ${t.sender ?? t.receiver ?? ""}`]),
        claim: c.can("finance.manage") ? await options.claims(q) : [], project: await options.projects(q),
        component: c.can("inventory.manage") ? await options.components(q) : [], member: c.can("members.manage") ? await options.members(q) : [[c.me.id, c.me.full_name] as Opt],
      },
    };
  });

  return (
    <>
      <PageHeader title="Documents" sub="Invoices, proofs, quotations and project files">
        <DocUpload targets={d.targets} />
      </PageHeader>
      <Stats items={[{ label: c.can("documents.all") ? "Files stored" : "Files you can see", value: d.usage.files }, { label: "Storage used by them", value: size(d.usage.bytes), note: "Thumbnails not counted" }]} />
      <Panel>
        <div className="flex flex-wrap gap-2 border-b border-line p-2">
          <SearchBox placeholder="Search file name" />
          <form method="get" className="flex flex-wrap gap-2">
            {s.q && <input type="hidden" name="q" value={s.q} />}
            <select name="category" defaultValue={s.category ?? ""} className="input !w-auto" aria-label="Category">
              <option value="">All categories</option>{CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <button className="btn">Apply</button>
          </form>
        </div>
        <Table rows={d.rows} empty="No documents match." cols={[
          { h: "File", cell: (r: any) => <Preview a={r} /> },
          { h: "Category", cell: (r: any) => nice(r.category) },
          { h: "Linked to", cell: (r: any) => (
            <span className="flex flex-col items-start gap-0.5">
              {(r.links ?? []).map((l: any) => (
                <span key={l.link_id} className="flex items-center gap-1">
                  <Link className="link" href={`/${PATH[l.entity]}/${l.id}`}>{l.label}</Link>
                  <ActionButton action="removeAttachment" hidden={{ link_id: l.link_id }} confirm={`Remove this file from ${l.label}?`} className="btn btn-sm btn-danger">✕</ActionButton>
                </span>
              ))}
            </span>) },
          { h: "Uploaded by", cell: (r: any) => r.by ?? "—" },
          { h: "Date", cell: (r: any) => fmtDate(r.created_at) },
          { h: "Size", num: true, cell: (r: any) => size(r.size_bytes) },
          { h: "", cell: (r: any) => <a className="btn btn-sm" href={`/api/files/${r.id}?download=1`}>Download</a> },
        ]} />
        <Pager search={s} total={d.rows[0]?.total ?? 0} path="/documents" />
      </Panel>
    </>
  );
}
