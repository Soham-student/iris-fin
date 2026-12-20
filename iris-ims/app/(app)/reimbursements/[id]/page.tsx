import Link from "next/link";
import { notFound } from "next/navigation";
import { ctx } from "@/lib/auth";
import { PageHeader, Panel, Table, Badge, Stats, Details } from "@/components/ui";
import { FormDialog, ActionForm } from "@/components/form";
import { Attachments, Uploader } from "@/components/attachments";
import { TxnTable } from "@/components/txn";
import { TxnDialog } from "@/components/txn-dialog";
import { money, fmtDate, todayIST, nice } from "@/lib/format";
import { txnQuery, type Txn } from "@/lib/queries";
import { txnOptions } from "@/lib/txn-options";
import { attachmentsFor } from "@/lib/attachments";

export default async function Claim({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const c = await ctx();
  const finance = c.can("finance.manage"), all = c.can("finance.view");
  const d = await c.db(async (q) => {
    const [claim] = await q("select c.*, s.claimed, s.received, s.held from ims.claims c cross join lateral ims.claim_stats(c.id) s where c.id::text=$1", [id]);
    if (!claim) return null;
    const { sql, params: args } = txnQuery({ claim: claim.id, sort: "date_asc" }, 200, 0);
    return {
      claim,
      purchases: await q(
        `select p.id, p.po_no, p.purchase_date, p.total_paise, cp.claimed_paise, m.has_invoice, m.outstanding_paise
         from ims.claim_purchases cp join ims.purchases p on p.id=cp.purchase_id join ims.purchase_money m on m.purchase_id=p.id where cp.claim_id=$1 order by p.po_no`, [claim.id]),
      pending: finance ? await q(
        `select po.po_no, coalesce(m.full_name, f.name) as holder, sum(x.amount_paise) as amt
         from ims.claim_purchases cp join ims.purchases po on po.id=cp.purchase_id
         join ims.postings x on x.purchase_id=cp.purchase_id and x.active and x.kind='claim' and x.amount_paise>0
         join ims.transactions t on t.id=x.txn_id and t.status='pending'
         left join ims.members m on m.id=x.member_id left join ims.funds f on f.id=x.fund_id
         where cp.claim_id=$1 group by 1,2 order by 1,2`, [claim.id]) : [],
      plan: finance && claim.held > 0 ? await q("select * from ims.suggest_distribution($1)", [claim.id]) : [],
      txns: await q<Txn>(sql, args),
      files: await attachmentsFor(q, "claim", claim.id),
      o: await txnOptions(q, c.me, finance),
      receivers: await q("select distinct m.full_name from ims.transactions t join ims.members m on m.id=t.receiver_id where t.claim_id=$1 and t.type='college_receipt' and not t.reversed", [claim.id]),
    };
  });
  if (!d) notFound();
  const k = d.claim;
  const target = k.approved_paise ?? k.claimed;

  return (
    <>
      <PageHeader title={k.claim_no} sub={<Badge value={k.stage} />}>
        {finance && (
          <FormDialog label="Update stage" title="Update claim stage" action="claimStage" hidden={{ id: k.id }} fields={[
            { name: "stage", label: "Stage", type: "select", required: true, options: ["documents_pending", "ready", "submitted", "under_review", "approved", "rejected"].map((v) => [v, nice(v)]) },
            { name: "date", label: "Date", type: "date", value: todayIST() },
            { name: "approved", label: "Approved amount (₹)", type: "money", hint: "Blank = full claim" },
            { name: "college_ref", label: "College reference number", value: k.college_ref },
            { name: "remarks", label: "Remarks", type: "textarea", value: k.remarks },
          ]} />
        )}
        {finance && ["submitted", "under_review", "approved", "partially_received"].includes(k.stage) && (
          <TxnDialog o={d.o} label="Record money received" title="College money received" types={["college_receipt"]} preset={{ claim_id: k.id }} className="btn btn-primary" />
        )}
      </PageHeader>
      {/* a claim covers several people's purchases: a member sees its stage and their own part, not the totals */}
      {all && <Stats items={[
        { label: "Claimed", value: money(k.claimed) },
        { label: "Approved", value: k.approved_paise === null ? "—" : money(k.approved_paise) },
        { label: "Received", value: money(k.received) },
        { label: "Pending from college", value: k.stage === "rejected" ? "—" : money(target - k.received) },
        { label: "Held, not yet distributed", value: money(k.held), warn: k.held > 0 },
      ]} />}
      <Panel title="Details">
        {/* receipt details come from ledger rows, which only finance can read in full */}
        <Details rows={[["Submitted", fmtDate(k.submitted_on)], ["Approved on", fmtDate(k.approved_on)], ["College reference", k.college_ref],
          ...(all ? [["Last receipt", fmtDate(d.txns.filter((t) => t.type === "college_receipt" && !t.reversed).at(-1)?.occurred_at)],
            ["Money received by", d.receivers.map((r: any) => r.full_name).join(", ")]] as [string, React.ReactNode][] : []), ...(all ? [["Remarks", k.remarks]] as [string, React.ReactNode][] : [])]} />
      </Panel>
      <Panel title={all ? "Purchases in this claim" : "Your purchases in this claim"}>
        <Table rows={d.purchases} cols={[
          { h: "Purchase", cell: (r: any) => <Link className="link" href={`/purchases/${r.id}`}>{r.po_no}</Link> },
          { h: "Date", cell: (r: any) => fmtDate(r.purchase_date) },
          { h: "Invoice", cell: (r: any) => <Badge value={r.has_invoice ? "verified" : "missing"} text={r.has_invoice ? "Attached" : "Missing"} /> },
          { h: "Total", num: true, cell: (r: any) => money(r.total_paise) },
          { h: "Claimed", num: true, cell: (r: any) => money(r.claimed_paise) },
          { h: "Still owed by IRIS", num: true, cell: (r: any) => money(r.outstanding_paise) },
        ]} />
      </Panel>

      {d.pending.length > 0 && (
        <p role="status" className="mb-4 rounded-md border border-[var(--warn)]/50 bg-[var(--warn-soft)] px-3 py-2">
          <b>Not verified yet, so left out of any repayment:</b>{" "}
          {d.pending.map((r: any) => `${r.holder} ${money(r.amt)} (${r.po_no})`).join(", ")}. Verify these in the ledger first.
        </p>
      )}

      {d.plan.length > 0 && (
        <Panel title="Suggested distribution">
          <ActionForm action="distribute" hidden={{ claim_id: k.id, count: d.plan.length }} submit="Confirm: these amounts have been paid out" className="p-3">
            <p className="text-muted">Based on what is verified as outstanding. Edit any amount, then confirm only after the money has actually been transferred.</p>
            {d.plan.map((r: any, i: number) => (
              <div key={i} className="grid grid-cols-[1fr_9rem] items-center gap-2 sm:grid-cols-[8rem_1fr_10rem_9rem]">
                <span className="hidden sm:block">{r.po_no}</span>
                <span>{r.holder}{r.fund_id && <span className="text-muted"> (restore to fund)</span>}<span className="text-muted sm:hidden"> · {r.po_no}</span></span>
                <span className="hidden text-muted sm:block">owed {money(r.outstanding)}</span>
                <input type="hidden" name={`po_${i}`} value={r.purchase_id} />
                <input type="hidden" name={`member_${i}`} value={r.member_id ?? ""} />
                <input type="hidden" name={`fund_${i}`} value={r.fund_id ?? ""} />
                <input className="input num" name={`amt_${i}`} aria-label={`Amount for ${r.holder}`} inputMode="decimal" defaultValue={(r.suggested / 100).toFixed(2)} />
              </div>
            ))}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <label className="field"><span>Paid on</span><input className="input" type="date" name="occurred_at" defaultValue={todayIST()} required /></label>
              <label className="field"><span>Method</span><input className="input" name="method" /></label>
              <label className="field"><span>Reference (optional)</span><input className="input" name="reference_no" /></label>
            </div>
          </ActionForm>
        </Panel>
      )}

      <Panel title={all ? "Money in and out on this claim" : "Paid back to you from this claim"}><TxnTable rows={d.txns} empty="Nothing received yet." /></Panel>
      {all && <Panel title="Supporting documents" actions={finance && <Uploader entity="claim" entityId={k.id} categories={[["reimbursement", "Reimbursement document"]]} />}>
        <Attachments items={d.files} removable={finance} />
      </Panel>}
    </>
  );
}
