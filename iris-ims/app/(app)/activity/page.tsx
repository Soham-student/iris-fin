import { ctx } from "@/lib/auth";
import {
  PageHeader,
  Panel,
  Table,
  Pager,
  pageNo,
  PAGE_SIZE,
  type Search,
} from "@/components/ui";
import { fmtDateTime, nice } from "@/lib/format";
import { options } from "@/lib/queries";

const ENTITIES = [
  "authentication",
  "transactions",
  "purchases",
  "purchase_items",
  "claims",
  "claim_purchases",
  "stock_movements",
  "components",
  "bom_entries",
  "documents",
  "document_links",
  "members",
  "member_private",
  "member_roles",
  "roles",
  "projects",
  "funds",
  "fund_targets",
  "suppliers",
  "settings",
  "approval_rules",
  "lookups",
];
const VERB: Record<string, string> = {
  insert: "Added",
  update: "Changed",
  delete: "Removed",
  sign_in: "Signed in",
  sign_out: "Signed out",
};
const show = (v: unknown) =>
  v === null || v === undefined
    ? "—"
    : typeof v === "object"
      ? JSON.stringify(v)
      : String(v);

function Changes({ before, after }: { before: any; after: any }) {
  const keys = Object.keys(after ?? before ?? {}).filter(
    (k) =>
      !["id", "created_at"].includes(k) && (after?.[k] ?? before?.[k]) !== null,
  );
  if (!keys.length) return <>—</>;
  return (
    <details>
      <summary className='link cursor-pointer whitespace-nowrap'>
        {keys.length} field{keys.length > 1 ? "s" : ""}
      </summary>
      <dl className='mt-1 max-w-md text-[12.5px]'>
        {keys.map((k) => (
          <div key={k} className='flex gap-1.5'>
            <dt className='text-muted'>{k}</dt>
            <dd className='break-all'>
              {before && after
                ? `${show(before[k])} → ${show(after[k])}`
                : show((after ?? before)[k])}
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

export default async function ActivityLog({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  const s = await searchParams;
  const c = await ctx();
  const full = c.can("audit.view");
  const d = await c.db(async (q) => ({
    rows: full
      ? await q(
          `select a.*, coalesce(m.full_name,'System') as actor, count(*) over() as total from ims.audit_log a left join ims.members m on m.id=a.actor_id
           where ($1='' or a.entity=$1) and ($2='' or a.actor_id::text=$2) and ($3='' or a.label ilike '%'||$3||'%')
           order by a.id desc limit ${PAGE_SIZE} offset $4`,
          [
            s.entity ?? "",
            s.actor ?? "",
            s.q ?? "",
            (pageNo(s) - 1) * PAGE_SIZE,
          ],
        )
      : await q("select * from ims.recent_activity(50)"),
    members: await options.members(q),
  }));

  return (
    <>
      <PageHeader
        title='Logs'
        sub={
          full
            ? "Sign-ins and club actions, with timestamps."
            : "Your recent sign-ins and club actions."
        }
      />
      <Panel>
        {full && (
          <form
            method='get'
            className='flex flex-wrap gap-2 border-b border-line px-4 py-3'>
            <input
              className='input !w-48'
              name='q'
              placeholder='Record ID or name'
              defaultValue={s.q}
              aria-label='Record'
            />
            <select
              name='entity'
              defaultValue={s.entity ?? ""}
              className='input !w-auto'
              aria-label='Record type'>
              <option value=''>All records</option>
              {ENTITIES.map((v) => (
                <option key={v} value={v}>
                  {nice(v)}
                </option>
              ))}
            </select>
            <select
              name='actor'
              defaultValue={s.actor ?? ""}
              className='input !w-auto'
              aria-label='User'>
              <option value=''>Everyone</option>
              {d.members.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
            <button className='btn'>Apply</button>
          </form>
        )}
        <Table
          rows={d.rows}
          empty='No activity yet.'
          cols={[
            {
              h: "When",
              cell: (r: any) => (
                <span className='whitespace-nowrap'>{fmtDateTime(r.at)}</span>
              ),
            },
            { h: "User", cell: (r: any) => r.actor },
            {
              h: "Action",
              cell: (r: any) =>
                r.entity === "authentication"
                  ? (VERB[r.action] ?? nice(r.action))
                  : `${VERB[r.action] ?? nice(r.action)} ${nice(r.entity).toLowerCase()}`,
            },
            {
              h: "Record",
              cell: (r: any) =>
                r.entity === "authentication" ? "—" : (r.label ?? "—"),
            },
            {
              h: "Previous → new",
              hide: !full,
              cell: (r: any) => (
                <Changes before={r.old_values} after={r.new_values} />
              ),
            },
          ]}
        />
        {full && (
          <Pager search={s} total={d.rows[0]?.total ?? 0} path='/activity' />
        )}
      </Panel>
    </>
  );
}
