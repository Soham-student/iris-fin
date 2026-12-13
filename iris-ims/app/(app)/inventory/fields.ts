import type { Field } from "@/components/form";

export const componentFields = (look: any, suppliers: [string, string][], v: any = {}): Field[] => [
  { name: "name", label: "Component name", required: true, value: v.name },
  { name: "category", label: "Category", value: v.category, list: look.categories },
  { name: "specs", label: "Specifications", value: v.specs, full: true },
  { name: "unit", label: "Unit of measurement", value: v.unit ?? "pcs", list: look.units },
  { name: "unit_cost", label: "Unit cost (₹)", type: "money", value: v.unit_cost_paise ? v.unit_cost_paise / 100 : "" },
  { name: "min_stock", label: "Minimum stock level", type: "number", value: v.min_stock ?? 0 },
  { name: "supplier_id", label: "Supplier", type: "select", options: suppliers, value: v.supplier_id },
  ...(v.id ? [] : [
    { name: "location", label: "Storage location", list: look.locations } as Field,
    { name: "opening_qty", label: "Opening quantity", type: "number" } as Field,
  ]),
  { name: "is_tool", label: "Reusable tool that members borrow", type: "checkbox", value: v.is_tool },
  { name: "notes", label: "Notes", type: "textarea", value: v.notes },
];
