import { ctx } from "@/lib/auth";
import { Shell } from "@/components/shell";

export const dynamic = "force-dynamic";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const c = await ctx();
  const [s] = await c.db((q) =>
    q("select org_name, logo_text, logo_data, demo_mode from ims.settings"),
  );
  return (
    <Shell
      org={s?.org_name ?? "IRIS"}
      logoText={s?.logo_text ?? "IR"}
      logo={s?.logo_data ?? null}
      user={c.me.full_name}
      demo={!!s?.demo_mode}
      role={c.can("*") ? "Administrator" : c.can("finance.manage") ? "Finance" : "Member"}
      perms={c.perms}
      active={c.me.status === "active"}>
      {children}
    </Shell>
  );
}
