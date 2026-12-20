import Link from "next/link";
import { notFound } from "next/navigation";
import { ctx } from "@/lib/auth";
import { Notice, PageHeader, Panel, Stats, Table, Badge, Details, Pager, type Search } from "@/components/ui";
import { FormDialog, ActionButton } from "@/components/form";
import { Uploader } from "@/components/attachments";
import { TxnTable, TxnFilters } from "@/components/txn";
import { money, fmtDate } from "@/lib/format";
import { lookups, options, txnQuery, type Txn } from "@/lib/queries";
import { getMfaStatus } from "@/lib/inhouse-auth";
import { memberFields } from "../fields";

export default async function Member({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const { id } = await params;
  const s = await searchParams;
  const c = await ctx();
  const own = id === c.me.id;
  const seesHistory = own || c.can("finance.view");
  const d = await c.db(async (q) => {
    const [m] = await q(
      `select m.*, d.name as department, p.email, p.phone, p.roll_no from ims.members m left join ims.lookups d on d.id=m.department_id
       left join ims.member_private p on p.member_id=m.id where m.id::text=$1`, [id]);
    if (!m) return null;
    const { sql, params: args } = txnQuery({ ...s, member: m.id });
    return {
      m,
      totals: (await q("select * from ims.member_totals($1)", [m.id]))[0],
      txns: seesHistory ? await q<Txn>(sql, args) : [],
      bought: seesHistory ? await q(
        `select b.purchase_id as id, b.po_no, b.purchase_date, b.project, b.share, b.contributed as paid, b.returned, b.owed as due,
           (select string_agg(name, ', ') from ims.purchase_items i where i.purchase_id=b.purchase_id) as items
         from ims.bill_contributions() b where b.member_id=$1 order by b.purchase_date desc, b.po_no limit 100`, [m.id]) : [],
      look: await lookups(q),
      projects: await options.projects(q),
      roles: await q("select r.id, r.name, exists(select 1 from ims.member_roles mr where mr.role_id=r.id and mr.member_id=$1) as has from ims.roles r order by r.name", [m.id]),
      teams: (await q("select team_id from ims.member_teams where member_id=$1", [m.id])).map((r) => r.team_id),
      elevated: (await q("select ims.is_elevated($1) as e", [m.id]))[0].e as boolean,
    };
  });
  if (!d) notFound();
  const { m, totals: t } = d;
  let mfaEnabled = false;
  try {
    mfaEnabled = (await getMfaStatus(m.id)).enabled;
  } catch {}
  const manage = c.can("members.manage");
  const val = (v: number | undefined) => (t ? money(v) : "Private");
  const teamNames = d.look.departments.filter(([v]) => d.teams.includes(v)).map(([, l]) => l).join(", ");

  return (
    <>
      <PageHeader
        title={<span className="flex items-center gap-2.5">
          {m.photo_doc_id && <img src={`/api/files/${m.photo_doc_id}?thumb=1`} alt="" className="size-9 rounded-full object-cover" />}
          {m.full_name} <span className="text-[12.5px] font-normal text-muted">{m.code}</span></span>}
        sub={<><Badge value={m.status} /> · {m.club_title ?? "Member"}</>}>
        {seesHistory && <>
          <a className="btn" href={`/api/export/statement?member=${m.id}&format=pdf`}>Statement PDF</a>
          <a className="btn" href={`/api/export/statement?member=${m.id}&format=csv`}>Statement CSV</a>
        </>}
        {(own || manage) && <Uploader entity="member" entityId={m.id} categories={[["photo", "Photo"]]} accept="image/png,image/jpeg,image/webp" label="Set photo" />}
        {manage && <>
          <FormDialog label="Edit" title="Edit member" action="saveMember" hidden={{ id: m.id }} fields={memberFields(d.look, m)} wide />
          <FormDialog label="Teams" title="Teams" action="memberTeams" hidden={{ member_id: m.id }}>
            <div className="grid grid-cols-2 gap-1.5">
              {d.look.departments.map(([v, l]) => <label key={v} className="flex gap-2"><input type="checkbox" name="team" value={v} defaultChecked={d.teams.includes(v)} />{l}</label>)}
            </div>
          </FormDialog>
          <ActionButton action="createLogin" hidden={{ member_id: m.id }} confirm={m.auth_user_id ? "Set a new temporary password for this member?" : "Create a login for this member?"}>
            {m.auth_user_id ? "Reset password" : "Create login"}
          </ActionButton>
          {m.auth_user_id
            ? <ActionButton action="resetByEmail" hidden={{ member_id: m.id }}>Copy reset link</ActionButton>
            : <ActionButton action="inviteMember" hidden={{ member_id: m.id }}>Copy setup link</ActionButton>}
          {mfaEnabled && (
            <ActionButton action="resetMemberMfa" hidden={{ member_id: m.id }} confirm="Reset this member's authenticator app (2FA)? They will need to set it up again.">
              Reset 2FA
            </ActionButton>
          )}
          {!own && (!d.elevated || c.can("roles.manage")) && (
            <ActionButton action="deleteMember" hidden={{ member_id: m.id }} className="btn text-[var(--bad)]"
              confirm={`Permanently delete ${m.full_name}? This cannot be undone. A member who has purchases, payments, stock or documents on record cannot be deleted: archive them instead.`}>
              Delete
            </ActionButton>
          )}
        </>}
        {c.can("roles.manage") && (
          <FormDialog label="Permissions" title="Roles held" action="memberRoles" hidden={{ member_id: m.id }}>
            {d.roles.map((r: any) => <label key={r.id} className="flex gap-2"><input type="checkbox" name="role" value={r.id} defaultChecked={r.has} />{r.name}</label>)}
          </FormDialog>
        )}
      </PageHeader>
      <Notice search={s} />

      <Stats items={[
        { label: "Total paid towards bills", value: val(t?.contributed), note: t?.unverified ? `${money(t.unverified)} paid but unverified` : undefined },
        { label: "Reimbursements received", value: val(t?.returned) },
        { label: "Outstanding owed to member", value: val(t?.outstanding), warn: t?.outstanding > 0 },
        { label: "Shares still to pay", value: t ? money(d.bought.reduce((a: number, r: any) => a + (r.share == null ? 0 : Math.max(Number(r.share) - Number(r.paid), 0)), 0)) : "Private", warn: d.bought.some((r: any) => r.share != null && Number(r.share) > Number(r.paid)) },
      ]} />

      <Panel title="Details">
        <Details rows={[["Department", m.department], ["Year", m.year_of_study], ["Batch", m.batch], ["Teams", teamNames], ["Joined", fmtDate(m.joined_on)],
          ["Roll number", m.roll_no], ["Email", m.email], ["Phone", m.phone], ["Roles", d.roles.filter((r: any) => r.has).map((r: any) => r.name).join(", ")], ["Login", m.auth_user_id ? "Created" : "None"], ["Authenticator app (2FA)", manage || m.id === c.me.id ? (mfaEnabled ? "Enabled" : "Off") : "Private"]]} />
      </Panel>

      {!seesHistory ? <Panel><p className="p-3 text-muted">Transaction history and payment proofs are visible only to this member and finance officers.</p></Panel> : <>
        <Panel title="Bill by bill: what this member paid and is owed">
          <Table rows={d.bought} empty="No purchases yet." cols={[
            { h: "Purchase", cell: (r: any) => <Link className="link" href={`/purchases/${r.id}`}>{r.po_no}</Link> },
            { h: "Date", cell: (r: any) => fmtDate(r.purchase_date) },
            { h: "Items", cell: (r: any) => r.items },
            { h: "Project", cell: (r: any) => r.project ?? "—" },
            { h: "Share", num: true, cell: (r: any) => (r.share == null ? "—" : money(r.share)) },
            { h: "Paid", num: true, cell: (r: any) => money(r.paid) },
            { h: "Paid back", num: true, cell: (r: any) => money(r.returned) },
            { h: "To get back", num: true, cell: (r: any) => <b>{money(r.due)}</b> },
          ]} />
        </Panel>
        <Panel title="Transaction history">
          <TxnFilters search={s} projects={d.projects} />
          <TxnTable rows={d.txns} />
          <Pager search={s} total={d.txns[0]?.total ?? 0} path={`/members/${m.id}`} />
        </Panel>
      </>}
    </>
  );
}
