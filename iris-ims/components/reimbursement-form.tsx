"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { HiddenInputs, Inputs, Message, useKeptAction, type Field } from "./form";
import { uploadFile } from "./attachments";

const TYPES = "image/png,image/jpeg,image/webp,application/pdf";

/** Saves the request first, then sends the files straight to private storage, so large photos never pass through the server. */
export function ReimbursementForm({ fields, maxMb }: { fields: Field[]; maxMb: number }) {
  const { state, onSubmit, busy } = useKeptAction();
  const router = useRouter();
  const bill = useRef<HTMLInputElement>(null), proof = useRef<HTMLInputElement>(null);
  const [noBill, setNoBill] = useState(false);
  const [sending, setSending] = useState("");
  const [failed, setFailed] = useState<string[]>([]);
  const [tooBig, setTooBig] = useState("");
  const created = state.created;

  useEffect(() => {
    if (!created) return;
    void (async () => {
      const files = [
        ...[...(bill.current?.files ?? [])].map((file) => ({ file, entity: "purchase", entityId: created.purchase, category: "invoice" })),
        ...[...(proof.current?.files ?? [])].map((file) => ({ file, entity: "transaction", entityId: created.payment, category: "payment_proof" })),
      ];
      const errors: string[] = [];
      for (const [i, { file, ...target }] of files.entries()) {
        setSending(`Uploading file ${i + 1} of ${files.length}…`);
        const error = await uploadFile(target, file).catch(() => "The upload failed.");
        if (error) errors.push(`${file.name}: ${error}`);
      }
      setSending("");
      if (errors.length) setFailed(errors);
      else router.push(`/purchases/${created.purchase}?notice=requested`);
    })();
  }, [created, router]);

  if (created && failed.length)
    return (
      <div role="alert" className="flex flex-col gap-3">
        <p><b>Your request was saved, but not every file was attached.</b></p>
        <ul className="list-disc pl-5 text-muted">{failed.map((f) => <li key={f}>{f}</li>)}</ul>
        <p>Open the request and add the missing files there. You do not need to submit it again.</p>
        <div><Link className="btn btn-primary" href={`/purchases/${created.purchase}`}>Open the request</Link></div>
      </div>
    );

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    const big = [...(bill.current?.files ?? []), ...(proof.current?.files ?? [])].find((f) => f.size > maxMb * 1048576);
    setTooBig(big ? `${big.name} is larger than ${maxMb} MB. Choose a smaller file.` : "");
    if (big) return e.preventDefault();
    onSubmit(e);
  };
  const working = busy || !!created;

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <HiddenInputs action="requestReimbursement" state={state} />
      <Inputs fields={fields} />
      {/* the files are sent separately, so these inputs have no name */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="field">
          <label htmlFor="bill">Bill or invoice{!noBill && " *"}</label>
          <input id="bill" ref={bill} className="input" type="file" accept={TYPES} multiple required={!noBill} disabled={noBill} />
          <label className="flex items-center gap-2 font-normal">
            <input type="checkbox" name="no_bill" checked={noBill} onChange={(e) => { setNoBill(e.target.checked); if (e.target.checked && bill.current) bill.current.value = ""; }} />
            I do not have a bill
          </label>
        </div>
        <div className="field">
          <label htmlFor="proof">Payment screenshot</label>
          <input id="proof" ref={proof} className="input" type="file" accept={TYPES} multiple />
          <span className="font-normal">Helps the payment get checked sooner.</span>
        </div>
      </div>
      <p className="text-muted">Photos or PDF, up to {maxMb} MB each. Only you and the club&apos;s finance team can open payment screenshots.</p>
      <Message state={tooBig ? { error: tooBig } : state} />
      <div className="flex items-center gap-3">
        <button className="btn btn-primary" disabled={working}>{working ? "Submitting…" : "Submit request"}</button>
        {sending && <span role="status" className="text-muted">{sending}</span>}
      </div>
    </form>
  );
}
