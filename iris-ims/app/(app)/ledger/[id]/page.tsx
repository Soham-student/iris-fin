import Link from "next/link";
import { notFound } from "next/navigation";
import { ctx } from "@/lib/auth";
import { PageHeader, Panel, Details, Badge } from "@/components/ui";
import { ActionButton, FormDialog } from "@/components/form";
import { Attachments, Uploader } from "@/components/attachments";
import { money, fmtDateTime, TXN_LABEL } from "@/lib/format";
import { TXN_SELECT, parties } from "@/lib/queries";
import { attachmentsFor } from "@/lib/attachments";

export default async function Transaction({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const c = await ctx();
  const d = await c.db(async (q) => {
    const [t] = await q(`${TXN_SELECT} where t.id::text=$1`, [id]);
    if (!t) return null;
    const [x] = await q(
      `select rb.full_name as recorded_by, vb.full_name as verified_by, t.verified_at, t.created_at, t.reject_reason, t.is_historical,
         (select id from ims.transactions r where r.reverses_id=t.id) as reversal_id
       from ims.transactions t left join ims.members rb on rb.id=t.recorded_by left join ims.members vb on vb.id=t.verified_by where t.id=$1`, [t.id]);
    return { t: { ...t, ...x }, files: await attachmentsFor(q, "transaction", t.id) };
  });
  if (!d) notFound();
  const t = d.t;
  const [from, to] = parties(t);
  const finance = c.can("finance.manage");

  return (
    <>
      <PageHeader title={`${t.txn_no} · ${money(t.amount_paise)}`} sub={<>{TXN_LABEL[t.type]} · <Badge value={t.reversed ? "reversed" : t.status} /></>}>
        {finance && t.status === "pending" && <>
          <ActionButton action="verifyTxn" hidden={{ id: t.id }} className="btn btn-primary">Verify</ActionButton>
          <FormDialog label="Reject" title="Reject transaction" action="rejectTxn" hidden={{ id: t.id }} fields={[{ name: "reason", label: "Reason", required: true, full: true }]} submit="Reject" />
        </>}
        {finance && t.status === "verified" && !t.reversed && !t.reverses_id && (
          <FormDialog label="Reverse" className="btn btn-danger" title="Reverse transaction" action="reverseTxn" hidden={{ id: t.id }} submit="Post reversal"
            fields={[{ name: "reason", label: "Reason", required: true, full: true, hint: "The original stays on record. An equal and opposite entry is added." }]} />
        )}
      </PageHeader>
      <Panel title="Details">
        <Details rows={[
          ["Date and time", fmtDateTime(t.occurred_at)], ["From", from], ["To", to], ["Method", t.method], ["UPI / bank reference", t.reference_no],
          ["Purchase", t.purchase_id && <Link className="link" href={`/purchases/${t.purchase_id}`}>{t.po_no}</Link>], ["Project", t.project],
          ["Claim", t.claim_id && <Link className="link" href={`/reimbursements/${t.claim_id}`}>{t.claim_no}</Link>],
          ["Description", t.description], ["Recorded by", t.recorded_by], ["Recorded at", fmtDateTime(t.created_at)],
          ["Verified by", t.verified_by && `${t.verified_by}, ${fmtDateTime(t.verified_at)}`], ["Rejected because", t.reject_reason],
          ["Historical", t.is_historical ? "Yes" : "No"],
          ["Reversal", t.reversal_id ? <Link className="link" href={`/ledger/${t.reversal_id}`}>View reversing entry</Link> : t.reverses_id ? <Link className="link" href={`/ledger/${t.reverses_id}`}>View original</Link> : null],
        ]} />
      </Panel>
      <Panel title="Payment proof" actions={<Uploader entity="transaction" entityId={t.id} categories={[["payment_proof", "Payment proof"]]} label="Add files" />}>
        <Attachments items={d.files} empty="No payment proof attached" removable={t.status !== "verified"} />
      </Panel>
    </>
  );
}
