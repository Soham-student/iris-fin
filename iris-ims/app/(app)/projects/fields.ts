import type { Field } from "@/components/form";

export const projectFields = (look: any, members: [string, string][], v: any = {}): Field[] => [
  { name: "name", label: "Project name", required: true, value: v.name },
  { name: "category", label: "Category", value: v.category, list: look.projectCategories },
  { name: "department_id", label: "Department", type: "select", options: look.departments, value: v.department_id },
  { name: "lead_id", label: "Project lead", type: "select", options: members, value: v.lead_id },
  { name: "start_date", label: "Start date", type: "date", value: v.start_date },
  { name: "deadline", label: "Deadline", type: "date", value: v.deadline },
  { name: "budget", label: "Allocated budget (₹)", type: "money", value: v.budget_paise ? v.budget_paise / 100 : "" },
  { name: "status", label: "Status", type: "select", value: v.status ?? "active", options: [["planning", "Planning"], ["active", "Active"], ["on_hold", "On hold"], ["completed", "Completed"], ["cancelled", "Cancelled"]] },
  { name: "description", label: "Description", type: "textarea", value: v.description },
  { name: "notes", label: "Notes", type: "textarea", value: v.notes },
];
