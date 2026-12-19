import type { Field } from "@/components/form";
import type { Q } from "@/lib/db";
import { options, lookups } from "@/lib/queries";
import { todayIST } from "@/lib/format";

export async function editorData(q: Q, v: any = {}, canManage = false) {
  const look = await lookups(q);
  const header: Field[] = [
    {
      name: "purchase_date",
      label: "Purchase date",
      type: "date",
      required: true,
      value: v.purchase_date ?? todayIST(),
    },
    {
      name: "supplier_id",
      label: "Supplier",
      type: "select",
      options: await options.suppliers(q),
      value: v.supplier_id,
    },
    {
      name: "project_id",
      label: "Project",
      type: "select",
      options: await options.projects(q),
      value: v.project_id,
    },
    {
      name: "supplier_order_id",
      label: "Supplier order ID",
      value: v.supplier_order_id,
    },
    { name: "invoice_no", label: "Invoice number", value: v.invoice_no },
    {
      name: "ordered_by",
      label: "Ordered by",
      type: "select",
      options: await options.members(q),
      value: v.ordered_by,
    },
    {
      name: "payment_method",
      label: "Payment type",
      type: "select",
      value: v.mode === "offline" ? "cod" : (v.mode ?? "online"),
      options: [
        ["online", "Online"],
        ["cod", "COD"],
      ],
    },
    {
      name: "expected_date",
      label: "Expected delivery",
      type: "date",
      value: v.expected_date,
    },
    { name: "notes", label: "Notes", type: "textarea", value: v.notes },
    {
      name: "invoice_not_required",
      label: "No invoice will be available",
      type: "checkbox",
      value: v.invoice_not_required,
    },
  ];
  if (canManage && !v.id)
    header.push({
      name: "is_historical",
      label: "Historical purchase (already received)",
      type: "checkbox",
    });
  const components = await q<{
    id: string;
    name: string;
    unit_cost_paise: number;
  }>(
    "select id, name, unit_cost_paise from ims.components order by name limit 2000",
  );
  return { header, components };
}
