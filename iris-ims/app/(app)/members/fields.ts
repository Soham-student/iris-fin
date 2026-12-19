import type { Field } from "@/components/form";
import type { Opt } from "@/lib/queries";

export const memberFields = (
  look: { departments: Opt[]; batches: string[] },
  v: any = {},
  canChooseAccess = false,
): Field[] => [
  { name: "full_name", label: "Full name", required: true, value: v.full_name },
  ...(!v.id && canChooseAccess
    ? [
        {
          name: "initial_access",
          label: "Account access",
          type: "select",
          value: "member",
          options: [
            ["member", "Member"],
            ["administrator", "Administrator"],
          ],
        } as Field,
      ]
    : []),
  {
    name: "email",
    label: "Email",
    type: "email",
    value: v.email,
    hint: v.id ? "Used for the login" : "A new member is emailed a link to set their password",
  },
  { name: "phone", label: "Phone", value: v.phone },
  { name: "roll_no", label: "College roll number", value: v.roll_no },
  {
    name: "department_id",
    label: "Department",
    type: "select",
    options: look.departments,
    value: v.department_id,
  },
  {
    name: "year_of_study",
    label: "Year of study",
    type: "number",
    value: v.year_of_study,
  },
  {
    name: "club_title",
    label: "Club role (title)",
    value: v.club_title,
    hint: "Permissions are set separately",
  },
  {
    name: "batch",
    label: "Academic batch",
    value: v.batch,
    list: look.batches,
  },
  {
    name: "joined_on",
    label: "Joining date",
    type: "date",
    value: v.joined_on,
  },
  {
    name: "status",
    label: "Membership status",
    type: "select",
    value: v.status ?? "active",
    options: [
      ["active", "Active"],
      ["inactive", "Inactive"],
      ["graduated", "Graduated"],
      ["alumni", "Alumni"],
      ["archived", "Archived"],
    ],
  },
];
