import Link from "next/link";
import { ctx } from "@/lib/auth";
import {
  Notice,
  PageHeader,
  Panel,
  Table,
  Badge,
  Pager,
  pageNo,
  PAGE_SIZE,
  type Search,
} from "@/components/ui";
import { FormDialog, ActionButton, SearchBox } from "@/components/form";
import { money, fmtDate, nice } from "@/lib/format";
import { lookups } from "@/lib/queries";
import { memberFields } from "./fields";

export default async function Members({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  const s = await searchParams;
  const c = await ctx();
  const { rows, look } = await c.db(async (q) => ({
    rows: await q(
      // totals are worked out only for the members on this page
      `with page as (
         select m.id, count(*) over() as total from ims.members m
         where ($1 = '' or m.full_name ilike '%'||$1||'%' or m.code ilike '%'||$1||'%') and ($2 = '' or m.status=$2) and ($3 = '' or m.department_id::text=$3)
         order by length(m.code), m.code limit ${PAGE_SIZE} offset $4)
       select m.id, m.code, m.full_name, m.status, m.year_of_study, m.club_title, m.joined_on, m.photo_doc_id, m.is_demo, m.auth_user_id, d.name as department,
              p.email, p.phone, p.roll_no, t.contributed, t.returned, t.outstanding, t.deposit, page.total
       from page join ims.members m on m.id=page.id left join ims.lookups d on d.id=m.department_id left join ims.member_private p on p.member_id=m.id
       left join lateral ims.member_totals(m.id) t on true
       order by length(m.code), m.code`,
      [
        s.q ?? "",
        s.status ?? "",
        s.department ?? "",
        (pageNo(s) - 1) * PAGE_SIZE,
      ],
    ),
    look: await lookups(q),
  }));
  const seesMoney = c.can("finance.view");
  const contact = seesMoney || c.can("members.manage");
  const m = (v: number | null) => (v === null ? "Private" : money(v));

  return (
    <>
      <PageHeader
        title='Members'
        sub={seesMoney ? "Directory and each person's money position" : "Club directory"}>
        {(seesMoney || c.can("members.manage")) && (
          <a className='btn' href='/api/export/members?format=xlsx'>
            Export
          </a>
        )}
        {c.can("members.manage") && (
          <>
            <ActionButton
              action='bulkLogins'
              confirm='Create logins with temporary passwords for all active members who have an email but no login?'>
              Create missing logins
            </ActionButton>
            <FormDialog
              label='Add member'
              className='btn btn-primary'
              title='Add member'
              action='saveMember'
              fields={memberFields(look, {}, c.can("roles.manage"))}
              wide
            />
          </>
        )}
      </PageHeader>
      <Notice search={s} />
      <Panel>
        <div className='flex flex-wrap gap-2 border-b border-line p-2'>
          <SearchBox placeholder='Search name or member ID' />
          <form method='get' className='flex flex-wrap gap-2'>
            {s.q && <input type='hidden' name='q' value={s.q} />}
            <select
              name='status'
              defaultValue={s.status ?? ""}
              className='input !w-auto'
              aria-label='Status'>
              <option value=''>Any status</option>
              {["active", "inactive", "graduated", "alumni", "archived"].map(
                (v) => (
                  <option key={v} value={v}>
                    {nice(v)}
                  </option>
                ),
              )}
            </select>
            <select
              name='department'
              defaultValue={s.department ?? ""}
              className='input !w-auto'
              aria-label='Department'>
              <option value=''>All departments</option>
              {look.departments.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
            <button className='btn'>Apply</button>
          </form>
        </div>
        <Table
          rows={rows}
          empty='No members match.'
          cols={[
            {
              h: "Member",
              cell: (r: any) => (
                <Link
                  href={`/members/${r.id}`}
                  className='flex items-center gap-2'>
                  {r.photo_doc_id ? (
                    <img
                      loading='lazy'
                      src={`/api/files/${r.photo_doc_id}?thumb=1`}
                      alt=''
                      className='size-7 rounded-full object-cover'
                    />
                  ) : (
                    <span className='grid size-7 shrink-0 place-items-center rounded-full bg-accent-soft text-[11px] font-semibold text-accent'>
                      {r.full_name
                        .split(" ")
                        .map((w: string) => w[0])
                        .slice(0, 2)
                        .join("")}
                    </span>
                  )}
                  <span>
                    <span className='link whitespace-nowrap'>
                      {r.full_name}
                    </span>
                    {r.is_demo && (
                      <span className='ml-1 text-[10px] text-[var(--warn)]'>
                        DEMO
                      </span>
                    )}
                    <span className='block text-[11px] text-muted'>
                      {r.code}
                    </span>
                  </span>
                </Link>
              ),
            },
            {
              h: "Department",
              cell: (r: any) => (
                <>
                  {r.department ?? "—"}
                  <div className='text-[11px] text-muted'>
                    {r.year_of_study ? `Year ${r.year_of_study}` : ""}
                  </div>
                </>
              ),
            },
            { h: "Club role", cell: (r: any) => r.club_title ?? "Member" },
            { h: "Contributed", hide: !seesMoney, num: true, cell: (r: any) => m(r.contributed) },
            { h: "Returned", hide: !seesMoney, num: true, cell: (r: any) => m(r.returned) },
            {
              h: "Outstanding",
              hide: !seesMoney,
              num: true,
              cell: (r: any) => <b>{m(r.outstanding)}</b>,
            },
            { h: "Fund deposit", hide: !seesMoney, num: true, cell: (r: any) => m(r.deposit) },
            { h: "Status", cell: (r: any) => <Badge value={r.status} /> },
            {
              h: "Roll no.",
              hide: !contact,
              cell: (r: any) => (
                <span className='whitespace-nowrap'>{r.roll_no ?? "—"}</span>
              ),
            },
            {
              h: "Contact",
              hide: !contact,
              cell: (r: any) => (
                <>
                  {r.email ?? "—"}
                  <div className='text-[11px] text-muted'>{r.phone}</div>
                </>
              ),
            },
            { h: "Joined", cell: (r: any) => fmtDate(r.joined_on) },
          ]}
        />
        <Pager search={s} total={rows[0]?.total ?? 0} path='/members' />
      </Panel>
    </>
  );
}
