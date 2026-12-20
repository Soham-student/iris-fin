import { ctx } from "@/lib/auth";
import { PageHeader, Panel, Table, Tabs, type Search } from "@/components/ui";
import {
  ActionForm,
  ActionButton,
  FormDialog,
  Inputs,
  type Field,
} from "@/components/form";
import { money, nice } from "@/lib/format";
import { lookups } from "@/lib/queries";
import { getMfaStatus } from "@/lib/inhouse-auth";
import { MfaSettingsPanel } from "@/components/mfa-settings";
import { IMPORT_COLUMNS } from "@/lib/importer";

const PERMS: [string, string][] = [
  ["members.manage", "Manage members and logins"],
  ["roles.manage", "Change roles and permissions"],
  ["settings.manage", "Change settings"],
  ["purchases.manage", "Manage purchases and suppliers"],
  ["purchases.approve", "Approve purchases"],
  ["finance.view", "See all financial records"],
  ["finance.manage", "Record and verify money"],
  ["inventory.manage", "Manage stock"],
  ["bom.edit", "Edit any BOM"],
  ["projects.manage", "Manage projects"],
  ["documents.all", "Open every document"],
  ["audit.view", "See the full activity log"],
  ["purchases.request", "Request purchases (otherwise read-only)"],
  ["self.write", "Record own payments and upload their proofs"],
];
const LOOKUPS: [string, string][] = [
  ["department", "Departments and subteams"],
  ["batch", "Academic batches"],
  ["component_category", "Component categories"],
  ["subsystem", "BOM subsystems"],
  ["project_category", "Project categories"],
  ["location", "Storage locations"],
  ["unit", "Units"],
  ["payment_method", "Payment methods"],
];

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  const s = await searchParams;
  const c = await ctx();
  const tabs = [
    { id: "account", label: "My account", show: true },
    {
      id: "organisation",
      label: "Organisation",
      show: c.can("settings.manage"),
    },
    { id: "roles", label: "Roles and approvals", show: c.can("roles.manage") },
    { id: "lists", label: "Lists", show: c.can("settings.manage") },
    {
      id: "data",
      label: "Data",
      show:
        c.can("settings.manage") ||
        c.can("finance.manage") ||
        c.can("inventory.manage"),
    },
  ].filter((t) => t.show);
  const tab = tabs.find((t) => t.id === s.tab)?.id ?? "account";
  const d = await c.db(async (q) => ({
    settings: (await q("select * from ims.settings"))[0],
    roles: await q(
      "select r.*, a.max_paise, (a.role_id is not null) as has_rule, (select count(*) from ims.member_roles mr where mr.role_id=r.id) as holders from ims.roles r left join ims.approval_rules a on a.role_id=r.id order by r.is_system desc, r.name",
    ),
    look: await lookups(q),
  }));
  const st = d.settings;
  let mfa = { enabled: false, required: false, recoveryLeft: 0 };
  try {
    const ms = await getMfaStatus(c.me.id);
    mfa = { enabled: ms.enabled, required: ms.required, recoveryLeft: ms.recoveryLeft };
  } catch {}
  const roleBody = (r: any = {}) => (
    <>
      <Inputs
        fields={[
          { name: "name", label: "Role name", required: true, value: r.name },
          {
            name: "max",
            label: "Approval limit (₹)",
            type: "money",
            value: r.max_paise ? r.max_paise / 100 : "",
            hint: "Used with 'Approve purchases'. Blank = no limit",
          },
        ]}
      />
      <div className='grid grid-cols-1 gap-1 sm:grid-cols-2'>
        {PERMS.map(([v, l]) => (
          <label key={v} className='flex gap-2'>
            <input
              type='checkbox'
              name='perm'
              value={v}
              defaultChecked={r.permissions?.includes(v)}
            />
            {l}
          </label>
        ))}
      </div>
    </>
  );
  return (
    <>
      <PageHeader title='Settings' />
      <Tabs
        current={tab}
        tabs={tabs.map((t) => ({ ...t, href: `/settings?tab=${t.id}` }))}
      />

      {tab === "account" && (
        <>
          <Panel title='Authenticator app (2FA)'>
            <MfaSettingsPanel
              enabled={mfa.enabled}
              required={mfa.required}
              recoveryLeft={mfa.recoveryLeft}
            />
          </Panel>
          <Panel title='Change password'>
            <ActionForm
              action='changePassword'
              submit='Change password'
              className='max-w-sm p-4'>
              <p className='text-muted'>Signed in as {c.email}</p>
              <Inputs
                fields={[
                  {
                    name: "password",
                    label: "New password",
                    type: "password",
                    required: true,
                    full: true,
                  },
                  {
                    name: "confirm",
                    label: "Repeat new password",
                    type: "password",
                    required: true,
                    full: true,
                  },
                ]}
              />
            </ActionForm>
          </Panel>
        </>
      )}

      {tab === "organisation" && (
        <Panel title='Organisation'>
          <ActionForm
            action='saveSettings'
            submit='Save settings'
            className='max-w-2xl p-4'>
            <Inputs
              fields={[
                {
                  name: "org_name",
                  label: "Name",
                  required: true,
                  value: st.org_name,
                },
                {
                  name: "logo_text",
                  label: "Logo letters",
                  required: true,
                  value: st.logo_text,
                },
                {
                  name: "logo",
                  label: "Logo image (optional, under 100 KB)",
                  type: "file",
                  accept: "image/png,image/jpeg,image/webp",
                },
                {
                  name: "remove_logo",
                  label: "Remove logo image",
                  type: "checkbox",
                },
                {
                  name: "po_prefix",
                  label: "Purchase ID prefix",
                  required: true,
                  value: st.po_prefix,
                },
                {
                  name: "max_file_mb",
                  label: "Largest upload (MB)",
                  type: "number",
                  required: true,
                  value: st.max_file_mb,
                },
                {
                  name: "fy_start_month",
                  label: "Financial year starts in",
                  type: "select",
                  required: true,
                  value: String(st.fy_start_month),
                  options: Array.from({ length: 12 }, (_, i) => [
                    String(i + 1),
                    new Date(2000, i, 1).toLocaleString("en-IN", {
                      month: "long",
                    }),
                  ]),
                },
                {
                  name: "ay_start_month",
                  label: "Academic year starts in",
                  type: "select",
                  required: true,
                  value: String(st.ay_start_month),
                  options: Array.from({ length: 12 }, (_, i) => [
                    String(i + 1),
                    new Date(2000, i, 1).toLocaleString("en-IN", {
                      month: "long",
                    }),
                  ]),
                },
                {
                  name: "member_totals_visible",
                  label: "Members can see each other's contribution totals",
                  type: "checkbox",
                  value: st.member_totals_visible,
                  full: true,
                },
                {
                  name: "proofs_visible_to_all",
                  label:
                    "Club policy: every member may open payment screenshots",
                  type: "checkbox",
                  value: st.proofs_visible_to_all,
                  full: true,
                },
                {
                  name: "require_mfa",
                  label:
                    "Require authenticator app (2FA) for all members",
                  type: "checkbox",
                  value: st.require_mfa,
                  full: true,
                },
              ]}
            />
          </ActionForm>
        </Panel>
      )}

      {tab === "roles" && (
        <Panel
          title='Roles'
          actions={
            <FormDialog
              label='New role'
              title='New role'
              action='saveRole'
              wide>
              {roleBody()}
            </FormDialog>
          }>
          <Table
            rows={d.roles}
            cols={[
              { h: "Role", cell: (r: any) => r.name },
              { h: "Members", num: true, cell: (r: any) => r.holders },
              {
                h: "Can",
                cell: (r: any) =>
                  r.permissions.includes("*")
                    ? "Everything"
                    : PERMS.filter(([v]) => r.permissions.includes(v))
                        .map(([, l]) => l)
                        .join(", "),
              },
              {
                h: "Approval limit",
                num: true,
                cell: (r: any) =>
                  r.permissions.includes("*")
                    ? "No limit"
                    : r.has_rule
                      ? r.max_paise
                        ? money(r.max_paise)
                        : "No limit"
                      : "—",
              },
              {
                h: "",
                cell: (r: any) =>
                  r.name !== "Administrator" && (
                    <FormDialog
                      label='Edit'
                      className='btn btn-sm'
                      title={`Edit ${r.name}`}
                      action='saveRole'
                      hidden={{ id: r.id }}
                      wide>
                      {roleBody(r)}
                    </FormDialog>
                  ),
              },
            ]}
          />
          <p className='border-t border-line px-4 py-2 text-muted'>
            Assign roles from a member's profile. A member may hold several.
          </p>
        </Panel>
      )}

      {tab === "lists" && (
        <div className='grid gap-x-4 lg:grid-cols-2'>
          {LOOKUPS.map(([kind, title]) => (
            <Panel
              key={kind}
              title={title}
              actions={
                <FormDialog
                  label='Add'
                  className='btn btn-sm'
                  title={`Add to ${title}`}
                  action='saveLookup'
                  hidden={{ kind }}
                  fields={[
                    { name: "name", label: "Name", required: true, full: true },
                    ...(kind === "department"
                      ? [
                          {
                            name: "parent_id",
                            label: "Subteam of (optional)",
                            type: "select",
                            options: d.look.departments,
                            full: true,
                          } as Field,
                        ]
                      : []),
                  ]}
                />
              }>
              <ul className='flex flex-wrap gap-1.5 p-4'>
                {d.look.rows
                  .filter((r) => r.kind === kind)
                  .map((r) => (
                    <li
                      key={r.id}
                      className='flex items-center gap-1 rounded-md border border-line py-0.5 pl-2 pr-0.5'>
                      {r.parent ? `${r.parent} › ` : ""}
                      {r.name}
                      <ActionButton
                        action='deleteLookup'
                        hidden={{ id: r.id }}
                        confirm={`Remove "${r.name}" from the list?`}
                        className='btn btn-sm !border-0'>
                        ✕
                      </ActionButton>
                    </li>
                  ))}
              </ul>
            </Panel>
          ))}
        </div>
      )}

      {tab === "data" && (
        <>
          <Panel title='Import CSV or Excel'>
            <ActionForm
              action='importData'
              submit='Import'
              className='max-w-2xl p-4'>
              <Inputs
                fields={[
                  {
                    name: "kind",
                    label: "What is in the file",
                    type: "select",
                    required: true,
                    options: Object.keys(IMPORT_COLUMNS).map((k) => [
                      k,
                      nice(k),
                    ]),
                  },
                  {
                    name: "file",
                    label: "File",
                    type: "file",
                    required: true,
                    accept: ".csv,.xlsx",
                  },
                ]}
              />
              <p className='text-muted'>
                The first row must be column names. Rows already imported are
                skipped; rows with problems are listed and the rest still go in.
                Missing payment proof is fine. Imported payments stay unverified
                until a treasurer checks them.
              </p>
              <details>
                <summary className='link cursor-pointer'>
                  Column names for each type
                </summary>
                <ul className='mt-1.5 text-[12.5px]'>
                  {Object.entries(IMPORT_COLUMNS).map(([k, v]) => (
                    <li key={k} className='mb-1'>
                      <b>{nice(k)}:</b> <code className='break-all'>{v}</code>
                    </li>
                  ))}
                </ul>
              </details>
            </ActionForm>
          </Panel>
          <Panel title='Export'>
            <div className='flex flex-wrap gap-2 p-4'>
              {["ledger", "purchases", "members", "inventory"].map((k) => (
                <a
                  key={k}
                  className='btn'
                  href={`/api/export/${k}?format=xlsx`}>
                  {nice(k)} (Excel)
                </a>
              ))}
            </div>
          </Panel>
          {c.can("settings.manage") && (
            <Panel title='Demonstration data'>
              <div className='flex max-w-2xl flex-col gap-3 p-4'>
                {st.demo_mode ? (
                  <ActionForm
                    action='purgeDemo'
                    submit='Remove all demonstration data'>
                    <p>
                      This deletes every purchase, transaction, claim, part,
                      project, file and demo member, including records you added
                      while demo mode was on. Members you added yourself, your
                      login, settings, roles and lists stay.
                    </p>
                    <label className='field max-w-72'>
                      <span>Type DELETE DEMO DATA to confirm</span>
                      <input
                        className='input'
                        name='confirm'
                        required
                        pattern='DELETE DEMO DATA'
                      />
                    </label>
                  </ActionForm>
                ) : (
                  <>
                    <p className='text-muted'>
                      Loads 10 fictional members and sample records covering
                      every workflow. Only possible while there are no real
                      purchases, parts or transactions.
                    </p>
                    <div>
                      <ActionButton
                        action='loadDemo'
                        confirm='Load fictional demonstration data?'>
                        Load demo data
                      </ActionButton>
                    </div>
                  </>
                )}
              </div>
            </Panel>
          )}
        </>
      )}
    </>
  );
}
