import { ActionButton, FormDialog, type Field } from "@/components/form";
import { ctx } from "@/lib/auth";
import { PageHeader, Panel, Table } from "@/components/ui";

export default async function SuppliersPage() {
  const c = await ctx();
  if (!c.can("purchases.manage")) {
    return (
      <>
        <PageHeader title='Suppliers' />
        <Panel>
          <p className='p-3 text-muted'>
            You do not have permission to manage suppliers.
          </p>
        </Panel>
      </>
    );
  }
  const suppliers = await c.db((q) =>
    q("select * from ims.suppliers order by name"),
  );
  const fields = (v: any = {}): Field[] => [
    { name: "name", label: "Name", required: true, value: v.name },
    { name: "website", label: "Website", type: "url", value: v.website },
    { name: "phone", label: "Phone", value: v.phone },
    { name: "notes", label: "Notes", value: v.notes, full: true },
  ];

  return (
    <>
      <PageHeader title='Suppliers' sub='Manage supplier contact details.'>
        <FormDialog
          label='Add supplier'
          title='Add supplier'
          action='saveSupplier'
          fields={fields()}
        />
      </PageHeader>
      <Panel>
        <Table
          rows={suppliers}
          empty='No suppliers yet.'
          cols={[
            { h: "Name", cell: (r: any) => r.name },
            {
              h: "Website",
              cell: (r: any) =>
                r.website ? (
                  <a
                    className='link'
                    href={r.website}
                    target='_blank'
                    rel='noreferrer'>
                    {r.website}
                  </a>
                ) : (
                  "—"
                ),
            },
            { h: "Phone", cell: (r: any) => r.phone ?? "—" },
            { h: "Notes", cell: (r: any) => r.notes ?? "—" },
            {
              h: "",
              cell: (r: any) => (
                <div className='flex gap-1'>
                  <FormDialog
                    label='Edit'
                    className='btn btn-sm'
                    title='Edit supplier'
                    action='saveSupplier'
                    hidden={{ id: r.id }}
                    fields={fields(r)}
                  />
                  <ActionButton
                    action='deleteSupplier'
                    hidden={{ id: r.id }}
                    confirm={`Delete supplier “${r.name}”? This is only allowed if no purchase, component, or BOM uses it.`}
                    className='btn btn-sm'>
                    Delete
                  </ActionButton>
                </div>
              ),
            },
          ]}
        />
      </Panel>
    </>
  );
}
