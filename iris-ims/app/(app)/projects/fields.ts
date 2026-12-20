import type { Field } from "@/components/form";

export const projectFields = (
  look: any,
  members: [string, string][],
  v: any = {},
): Field[] => [
  {
    name: "kind",
    label: "Type",
    type: "select",
    value: v.kind ?? "project",
    options: [
      ["project", "Project"],
      ["event", "Event"],
    ],
  },
  { name: "name", label: "Name", required: true, value: v.name },
  {
    name: "category",
    label: "Category",
    type: "select",
    value: v.category,
    options: Array.from(
      new Set<string>([
        ...(look.projectCategories ?? []),
        ...(v.category ? [v.category] : []),
      ]),
    ).map((category): [string, string] => [category, category]),
  },
  {
    name: "lead_id",
    label: "Lead / organiser",
    type: "select",
    options: members,
    value: v.lead_id,
  },
  {
    name: "start_date",
    label: "Start date",
    type: "date",
    value: v.start_date,
  },
  { name: "deadline", label: "Deadline", type: "date", value: v.deadline },
  {
    name: "budget",
    label: "Allocated budget (₹)",
    type: "money",
    value: v.budget_paise ? v.budget_paise / 100 : "",
  },
  {
    name: "status",
    label: "Status",
    type: "select",
    value: v.status ?? "active",
    options: [
      ["planning", "Planning"],
      ["active", "Active"],
      ["on_hold", "On hold"],
      ["completed", "Completed"],
      ["cancelled", "Cancelled"],
    ],
  },
  {
    name: "description",
    label: "Description",
    type: "textarea",
    value: v.description,
  },
  { name: "notes", label: "Notes", type: "textarea", value: v.notes },
];
