import Link from "next/link";
import { notFound } from "next/navigation";
import { ctx } from "@/lib/auth";
import {
  Notice,
  PageHeader,
  Panel,
  Table,
  Badge,
  Details,
  Stats,
  type Search,
} from "@/components/ui";
import { ActionButton, ActionForm, Modal, FormDialog } from "@/components/form";
import { Attachments, Uploader } from "@/components/attachments";
import { TxnTable } from "@/components/txn";
import { TxnDialog } from "@/components/txn-dialog";
import { SplitPurchase } from "@/components/split-purchase";
import { money, fmtDate, nice, qty, todayIST } from "@/lib/format";
import { options, reimbursements, txnQuery, type Txn } from "@/lib/queries";
import { ReimbursementSteps } from "@/components/reimbursements";
import { txnOptions } from "@/lib/txn-options";
import { attachmentsFor } from "@/lib/attachments";
import { invoiceStatus, reimbStatus } from "@/lib/status";

export default async function Purchase({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Search>;
}) {
  const { id } = await params;
  const s = await searchParams;
  const c = await ctx();
  const d = await c.db(async (q) => {
    const [p] = await q(
      `select p.*, s.name as supplier, s.website, pr.name as project, rq.full_name as requested_name, ob.full_name as ordered_name, ab.full_name as approved_name,
         m.paid_paise, m.outstanding_paise, m.claimed_paise, m.reimbursed_paise, m.has_invoice, m.payment_status, ims.can_approve(p.total_paise) as can_approve
       from ims.purchases p join ims.purchase_money m on m.purchase_id=p.id left join ims.suppliers s on s.id=p.supplier_id left join ims.projects pr on pr.id=p.project_id
       left join ims.members rq on rq.id=p.requested_by left join ims.members ob on ob.id=p.ordered_by left join ims.members ab on ab.id=p.approved_by
       where p.id::text=$1`,
      [id],
    );
    if (!p) return null;
    const { sql, params: args } = txnQuery(
      { purchase: p.id, sort: "date_asc" },
      100,
      0,
    );
    return {
      p,
      items: await q(
        "select i.*, c.part_id from ims.purchase_items i left join ims.components c on c.id=i.component_id where i.purchase_id=$1 order by i.name",
        [p.id],
      ),
      contributors: await q(
        "select * from ims.bill_contributions() where purchase_id=$1",
        [p.id],
      ),
      sharers: await q("select member_id, full_name from ims.bill_participants($1)", [p.id]),
      allMembers: await options.members(q),
      mine: (await reimbursements(q, { member: c.me.id, purchase: p.id }))[0],
      txns: await q<Txn>(sql, args),
      files: await attachmentsFor(q, "purchase", p.id),
      claims: await q(
        "select c.id, c.claim_no, c.stage, cp.claimed_paise from ims.claim_purchases cp join ims.claims c on c.id=cp.claim_id where cp.purchase_id=$1",
        [p.id],
      ),
      components: await options.components(q),
      o: await txnOptions(q, c.me, c.can("finance.manage")),
      sharesVisible: (
        await q("select member_totals_visible as ok from ims.settings")
      )[0].ok,
    };
  });
  if (!d) notFound();
  const { p, o } = d;
  const manage = c.can("purchases.manage"),
    inv = c.can("inventory.manage"),
    finance = c.can("finance.manage");
  const ownRequest = p.requested_by === c.me.id;
  const open = ["requested", "awaiting_approval"].includes(p.status);
  const canReceive =
    (manage || inv) &&
    ["approved", "ordered", "shipped", "partially_received"].includes(p.status);
  const toStock = d.items.filter((i: any) => i.received_qty > i.stocked_qty);
  const held = new Map<string, number>(d.contributors.map((r: any) => [r.member_id ?? `fund:${r.fund_id}`, Number(r.contributed)]));
  const bears = (k: string) => held.get(k) ?? 0;
  const step = (
    status: string,
    label: string,
    confirm?: string,
    primary?: boolean,
  ) => (
    <ActionButton
      action='purchaseStatus'
      hidden={{ id: p.id, status }}
      confirm={confirm}
      className={primary ? "btn btn-primary" : "btn"}>
      {label}
    </ActionButton>
  );

  return (
    <>
      <PageHeader
        title={p.po_no}
        sub={
          <>
            <Badge value={p.status} /> · {p.supplier ?? "No supplier"} ·{" "}
            {money(p.total_paise)}
          </>
        }>
        {p.status === "requested" &&
          (ownRequest || manage) &&
          step("awaiting_approval", "Send for approval", undefined, true)}
        {open &&
          p.can_approve &&
          (!ownRequest || c.can("*")) &&
          step(
            "approved",
            "Approve",
            `Approve ${p.po_no} for ${money(p.total_paise)}?`,
            true,
          )}
        {manage && p.status === "approved" && step("ordered", "Mark ordered")}
        {manage && p.status === "ordered" && step("shipped", "Mark shipped")}
        {p.status !== "cancelled" &&
          (manage || finance || (ownRequest && open)) && (
            <Link className='btn' href={`/purchases/${p.id}/edit`}>
              Edit
            </Link>
          )}
        {[
          "requested",
          "awaiting_approval",
          "approved",
          "ordered",
          "shipped",
        ].includes(p.status) &&
          (manage || (ownRequest && open)) &&
          step("cancelled", "Cancel", "Cancel this purchase?")}
      </PageHeader>
      <Notice search={s} />
      {d.mine && (
        <Panel title='Your reimbursement'>
          <ReimbursementSteps r={d.mine} />
        </Panel>
      )}
      <Stats
        items={[
          { label: "Total payable", value: money(p.total_paise) },
          {
            label: "Reimbursed by college",
            value: money(p.reimbursed_paise),
            note: p.claimed_paise
              ? `of ${money(p.claimed_paise)} claimed`
              : "Not claimed",
          },
          {
            label: "Owed back (members and fund)",
            value: money(p.outstanding_paise),
          },
        ]}
      />
      <Panel title='Details'>
        <Details
          rows={[
            ["Purchase date", fmtDate(p.purchase_date)],
            ["Supplier", p.supplier],
            [
              "Website",
              p.website && /^https?:\/\//.test(p.website) ? (
                <a
                  className='link'
                  href={p.website}
                  target='_blank'
                  rel='noreferrer'>
                  {p.website}
                </a>
              ) : (
                p.website
              ),
            ],
            ["Supplier order ID", p.supplier_order_id],
            ["Invoice number", p.invoice_no],
            ["Project", p.project],
            ["Requested by", p.requested_name],
            ["Ordered by", p.ordered_name],
            [
              "Approved by",
              p.approved_name &&
                `${p.approved_name}, ${fmtDate(p.approved_at)}`,
            ],
            ["Payment type", p.mode === "cod" ? "COD" : nice(p.mode)],
            ["Expected delivery", fmtDate(p.expected_date)],
            ["Actual delivery", fmtDate(p.delivered_date)],
            ["GST (CGST + SGST)", money(p.gst_paise)],
            [
              "Invoice status",
              <Badge
                key='i'
                value={invoiceStatus(p)[0]}
                text={invoiceStatus(p)[1]}
              />,
            ],
            [
              "Reimbursement status",
              <Badge
                key='r'
                value={reimbStatus(p)[0]}
                text={reimbStatus(p)[1]}
              />,
            ],
            ["Notes", p.notes],
          ]}
        />
      </Panel>

      <Panel
        title='Components'
        actions={
          canReceive && (
            <Modal
              label='Record delivery'
              title='Record delivery'
              className='btn'
              wide>
              <ActionForm
                action='receiveItems'
                hidden={{ purchase_id: p.id }}
                submit='Save delivery'
                className='p-4'>
                <label className='field max-w-48'>
                  <span>Received on</span>
                  <input
                    className='input'
                    type='date'
                    name='date'
                    defaultValue={todayIST()}
                    required
                  />
                </label>
                {d.items
                  .filter((i: any) => i.received_qty < i.qty)
                  .map((i: any) => (
                    <div
                      key={i.id}
                      className='grid grid-cols-1 items-end gap-2 sm:grid-cols-[1fr_8rem_1fr]'>
                      <div>
                        <div>{i.name}</div>
                        <div className='text-muted'>
                          {qty(i.qty - i.received_qty)} still expected
                        </div>
                      </div>
                      <label className='field'>
                        <span>Received now</span>
                        <input
                          className='input'
                          type='number'
                          name={`recv_${i.id}`}
                          min='0'
                          max={i.qty - i.received_qty}
                          step='any'
                          defaultValue={i.qty - i.received_qty}
                        />
                      </label>
                      {inv && !i.component_id ? (
                        <label className='field'>
                          <span>Inventory part</span>
                          <select className='input' name={`comp_${i.id}`}>
                            <option value=''>Create a new part</option>
                            {d.components.map(([v, l]) => (
                              <option key={v} value={v}>
                                {l}
                              </option>
                            ))}
                          </select>
                        </label>
                      ) : (
                        <span className='pb-1.5 text-muted'>{i.part_id}</span>
                      )}
                    </div>
                  ))}
                {inv && (
                  <>
                    <label className='flex gap-2'>
                      <input type='checkbox' name='stock' defaultChecked />{" "}
                      Checked and working: add to inventory now
                    </label>
                    <label className='flex gap-2'>
                      <input type='checkbox' name='allocate' defaultChecked />{" "}
                      Allocate BOM items to their project
                    </label>
                  </>
                )}
              </ActionForm>
            </Modal>
          )
        }>
        <Table
          rows={d.items}
          cols={[
            {
              h: "Component",
              cell: (i: any) => (
                <>
                  {i.component_id ? (
                    <Link
                      className='link'
                      href={`/inventory/${i.component_id}`}>
                      {i.name}
                    </Link>
                  ) : (
                    i.name
                  )}
                  <div className='text-[12.5px] text-muted'>{i.part_id}</div>
                </>
              ),
            },
            {
              h: "Link",
              cell: (i: any) =>
                i.url && /^https?:\/\//.test(i.url) ? (
                  <a
                    className='link'
                    href={i.url}
                    target='_blank'
                    rel='noreferrer'>
                    Open
                  </a>
                ) : (
                  "—"
                ),
            },
            { h: "Ordered", num: true, cell: (i: any) => qty(i.qty) },
            { h: "Received", num: true, cell: (i: any) => qty(i.received_qty) },
            { h: "In stock", num: true, cell: (i: any) => qty(i.stocked_qty) },
            {
              h: "Unit price",
              num: true,
              cell: (i: any) => money(i.unit_price_paise),
            },
            {
              h: "Amount",
              num: true,
              cell: (i: any) => money(Math.round(i.qty * i.unit_price_paise)),
            },
            {
              h: "",
              hide: !inv || !toStock.length,
              cell: (i: any) =>
                i.received_qty > i.stocked_qty && (
                  <FormDialog
                    label='Add to stock'
                    title={`Add ${i.name} to stock`}
                    action='stockItem'
                    hidden={{ item_id: i.id }}
                    className='btn btn-sm'
                    submit='Add'
                    fields={
                      i.component_id
                        ? []
                        : [
                            {
                              name: "component_id",
                              label: "Existing part (leave blank to create)",
                              type: "select",
                              options: d.components,
                              full: true,
                            },
                          ]
                    }>
                    <p>
                      {qty(i.received_qty - i.stocked_qty)} received and
                      verified will be added.
                    </p>
                  </FormDialog>
                ),
            },
          ]}
        />
      </Panel>

      <Panel
        title='Who pays what'
        actions={
          <>
            {finance && p.status !== "cancelled" && (
              <SplitPurchase
                purchaseId={p.id}
                title={p.po_no}
                total={p.total_paise}
                buyer={p.ordered_by ?? p.requested_by ?? ""}
                methods={o.methods}
                today={todayIST()}
                people={[
                  ...o.members.map(([v, l]) => ({ key: v, label: l, bears: bears(v) })),
                  ...o.funds.map(([v, l]) => ({ key: `fund:${v}`, label: `${l} (fund)`, bears: bears(`fund:${v}`) })),
                ]}
              />
            )}
            {(manage || finance || ownRequest) && p.status !== "cancelled" && (
              <FormDialog
                label={d.sharers.length ? "Change who shares" : "Split between people"}
                title={`Who is chipping in for ${p.po_no}?`}
                action='setParticipants'
                hidden={{ purchase_id: p.id }}
                submit='Save split'>
                <p className='text-muted'>
                  The bill ({money(p.total_paise)}) is divided equally between
                  the people you tick. Someone who has already paid cannot be
                  removed.
                </p>
                <div className='grid grid-cols-2 gap-x-4 gap-y-1'>
                  {d.allMembers.map(([v, l]: [string, string]) => (
                    <label key={v} className='flex items-center gap-2'>
                      <input
                        type='checkbox'
                        name='participant'
                        value={v}
                        defaultChecked={d.sharers.some((x: any) => x.member_id === v)}
                      />
                      {l}
                    </label>
                  ))}
                </div>
              </FormDialog>
            )}
            {(manage || finance || ownRequest) &&
              p.status !== "cancelled" &&
              d.sharers.length > 0 && (
                <FormDialog
                  label='Add a late contributor'
                  title='Someone else is joining this bill'
                  action='addContributor'
                  hidden={{ purchase_id: p.id }}
                  submit='Add and recalculate'>
                  <label className='field'>
                    <span>Member</span>
                    <select className='input' name='member_id' required defaultValue=''>
                      <option value='' disabled>
                        Choose…
                      </option>
                      {d.allMembers
                        .filter(([v]: [string, string]) => !d.sharers.some((x: any) => x.member_id === v))
                        .map(([v, l]: [string, string]) => (
                          <option key={v} value={v}>
                            {l}
                          </option>
                        ))}
                    </select>
                  </label>
                  <p className='text-muted'>
                    Everyone's equal share is recalculated for the new number
                    of people.
                  </p>
                  {finance && (
                    <label className='flex gap-2'>
                      <input type='checkbox' name='rebalance' defaultChecked />
                      The new person pays the others back now (records the
                      transfers so the amounts match the new shares)
                    </label>
                  )}
                </FormDialog>
              )}
            {p.status !== "cancelled" && (
              <>
                <TxnDialog
                  o={o}
                  label='Record a payment'
                  preset={{ purchase_id: p.id, type: "advance" }}
                  types={[
                    "advance",
                    "member_transfer",
                    "fund_purchase",
                    "supplier_refund",
                  ]}
                />
              </>
            )}
          </>
        }>
        <Table
          rows={d.contributors}
          empty={
            c.can("finance.view") || d.sharesVisible
              ? "Nobody has been added yet. Use “Split between people” to say who is chipping in."
              : "Individual contributions are visible to finance officers. None of yours are recorded here."
          }
          cols={[
            {
              h: "Person",
              cell: (r: any) =>
                r.member_id ? (
                  <Link className='link' href={`/members/${r.member_id}`}>
                    {r.holder}
                  </Link>
                ) : (
                  r.holder
                ),
            },
            {
              h: "Share",
              num: true,
              cell: (r: any) => (r.share == null ? "—" : money(r.share)),
            },
            { h: "Paid", num: true, cell: (r: any) => money(r.contributed) },
            {
              h: "Still to pay",
              num: true,
              cell: (r: any) =>
                r.share == null ? "—" : money(Math.max(Number(r.share) - Number(r.contributed), 0)),
            },
            { h: "Paid back", num: true, cell: (r: any) => money(r.returned) },
            {
              h: "To get back",
              num: true,
              cell: (r: any) => <b>{money(r.owed)}</b>,
            },
          ]}
        />
      </Panel>

      <Panel title='Transactions and payment proof'>
        <TxnTable
          rows={d.txns}
          empty='No transactions for this purchase that you can see.'
        />
      </Panel>

      <Panel
        title='Invoices and documents'
        actions={
          <>
            <Uploader
              entity='purchase'
              entityId={p.id}
              categories={[["invoice", "Bill"]]}
              label='Add bill'
            />
            <Uploader
              entity='purchase'
              entityId={p.id}
              categories={[
                ["quotation", "Quotation"],
                ["payment_proof", "Payment proof"],
                ["other", "Other"],
              ]}
              label='Add other document'
            />
          </>
        }>
        <Attachments items={d.files} empty='No invoice attached' removable />
      </Panel>

      <Panel
        title='Reimbursement claims'
        actions={
          c.can("finance.view") && (
            <Link className='link' href='/reimbursements'>
              Manage claims
            </Link>
          )
        }>
        <Table
          rows={d.claims}
          empty='Not included in any claim yet.'
          cols={[
            {
              h: "Claim",
              cell: (r: any) => (
                <Link className='link' href={`/reimbursements/${r.id}`}>
                  {r.claim_no}
                </Link>
              ),
            },
            { h: "Stage", cell: (r: any) => <Badge value={r.stage} /> },
            {
              h: "Claimed for this purchase",
              num: true,
              cell: (r: any) => money(r.claimed_paise),
            },
          ]}
        />
      </Panel>
    </>
  );
}
