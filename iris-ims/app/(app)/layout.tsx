import { ctx } from "@/lib/auth";
import { Shell } from "@/components/shell";

export const dynamic = "force-dynamic";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const c = await ctx();
  const [s, roles] = await c.db(async (q) => [
    (await q("select org_name, logo_text, logo_data, demo_mode from ims.settings"))[0],
    (await q("select string_agg(r.name, ', ' order by r.name) as names from ims.member_roles mr join ims.roles r on r.id=mr.role_id where mr.member_id=$1", [c.me.id]))[0]?.names,
  ]);
  return (
    <Shell
      org={s?.org_name ?? "IRIS"}
      logoText={s?.logo_text ?? "IR"}
      logo={s?.logo_data ?? null}
      user={c.me.full_name}
      roles={roles ?? "No role"}
      readOnly={!["purchases.request", "purchases.manage", "finance.manage", "inventory.manage", "bom.edit", "projects.manage", "members.manage", "settings.manage"].some(c.can)}
      demo={!!s?.demo_mode}
      canManageSuppliers={c.can("purchases.manage")}>
      {children}
    </Shell>
  );
}
