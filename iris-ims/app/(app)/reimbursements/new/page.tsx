import Link from "next/link";
import { ctx } from "@/lib/auth";
import { NoAccess, PageHeader, Panel } from "@/components/ui";
import { ReimbursementForm } from "@/components/reimbursement-form";
import { todayIST } from "@/lib/format";
import { lookups, options } from "@/lib/queries";
import type { Field } from "@/components/form";

export default async function NewReimbursement() {
  const c = await ctx();
  const finance = c.can("finance.manage");
  if (!finance && !c.can("self.write")) return <NoAccess title="Request reimbursement" />;
  const d = await c.db(async (q) => ({
    members: finance ? await options.members(q) : [],
    suppliers: await options.suppliers(q),
    projects: await options.projects(q),
    methods: (await lookups(q)).methods,
    maxMb: (await q("select max_file_mb from ims.settings"))[0].max_file_mb as number,
  }));
  const fields: Field[] = [
    ...(finance ? [{ name: "member_id", label: "Paid by", type: "select", required: true, options: d.members, value: c.me.id, full: true } as Field] : []),
    { name: "item", label: "What did you buy?", required: true, full: true },
    { name: "amount", label: "Amount you paid (₹)", type: "money", required: true },
    { name: "date", label: "Date you paid", type: "date", required: true, value: todayIST() },
    { name: "supplier_id", label: "Shop or supplier", type: "select", options: d.suppliers },
    { name: "project_id", label: "Project", type: "select", options: d.projects },
    { name: "method", label: "How did you pay?", list: d.methods, hint: "UPI, cash, card…" },
    { name: "reference_no", label: "UPI or bank reference" },
    { name: "invoice_no", label: "Bill number" },
    { name: "notes", label: "Notes", type: "textarea", hint: "Why it was needed, or the shop's name if it is not in the list." },
    ...(finance ? [{ name: "verified", label: "I have checked this payment (mark it verified)", type: "checkbox", full: true } as Field] : []),
  ];
  return (
    <>
      <PageHeader title="Request reimbursement" sub="For something you have already bought with your own money" />
      <Panel className="max-w-3xl">
        <div className="p-4 md:p-6"><ReimbursementForm fields={fields} maxMb={d.maxMb} /></div>
      </Panel>
      <p className="text-muted">
        Not bought yet, or several items on one order? <Link className="link" href="/purchases/new">Make a purchase request</Link> instead.
      </p>
    </>
  );
}
