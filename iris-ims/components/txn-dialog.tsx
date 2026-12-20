"use client";
import { useState } from "react";
import { FormDialog, Inputs, type Field } from "./form";
import { TXN_LABEL, todayIST } from "@/lib/format";

type Opt = [string, string];
export type TxnOptions = { members: Opt[]; purchases: Opt[]; funds: Opt[]; claims: Opt[]; methods: string[]; me: [string, string]; finance: boolean };
type Preset = { type?: string; purchase_id?: string; claim_id?: string; fund_id?: string; receiver_id?: string; sender_id?: string };

const OWN = ["advance", "member_transfer", "fund_deposit"];
const FINANCE = ["fund_purchase", "college_receipt", "repayment", "supplier_refund", "fund_withdrawal", "adjustment", "opening_balance"];

function TxnFields({ o, preset, types }: { o: TxnOptions; preset: Preset; types: string[] }) {
  const [type, setType] = useState(preset.type ?? types[0]);
  const [source, setSource] = useState(preset.claim_id || o.claims.length > 0 ? "college" : "external");
  const members = o.finance ? o.members : [o.me];
  const sel = (name: keyof Preset, label: string, options: Opt[], required = true, hint?: string): Field =>
    ({ name, label, type: "select", options, required, hint, value: preset[name] ?? (options.length === 1 ? options[0][0] : "") });

  const noClaimsHint = o.claims.length === 0
    ? "No active claims yet. Create one in Reimbursements → Claims to the college first, or choose another source above."
    : undefined;

  const f: Field[] = [];
  if (type === "advance") f.push(sel("sender_id", "Paid by", members), sel("purchase_id", "Purchase", o.purchases));
  if (type === "member_transfer") f.push({ ...sel("sender_id", "Sent by", o.members), value: preset.sender_id ?? (o.finance ? "" : o.me[0]) }, sel("receiver_id", "Received by", o.members), sel("purchase_id", "Towards purchase", o.purchases));
  if (type === "fund_deposit") f.push(sel("sender_id", "Deposited by", members), sel("fund_id", "Fund", o.funds));
  if (type === "fund_purchase") f.push(sel("fund_id", "Fund", o.funds), sel("purchase_id", "Purchase", o.purchases));
  if (type === "college_receipt") f.push(sel("claim_id", "Claim", o.claims, true, noClaimsHint), sel("receiver_id", "Received by", o.members));
  if (type === "repayment") {
    f.push(sel("receiver_id", "Repaid to", o.members), sel("purchase_id", "Against purchase", o.purchases, false));
    if (source === "college") f.push(sel("claim_id", "From claim", o.claims, true, noClaimsHint), sel("sender_id", "Paid out by", o.members, false));
    if (source === "fund") f.push(sel("fund_id", "Fund", o.funds));
  }
  if (type === "supplier_refund") f.push(sel("purchase_id", "Purchase", o.purchases), sel("receiver_id", "Refund received by member", o.members, false), sel("fund_id", "…or returned to fund", o.funds, false));
  if (type === "fund_withdrawal") f.push(sel("fund_id", "Fund", o.funds), sel("receiver_id", "Returned to", o.members));
  if (type === "adjustment") f.push({ name: "direction", label: "Effect", type: "select", required: true, value: "increase", options: [["increase", "Increase balance"], ["decrease", "Decrease balance"]] },
    sel("receiver_id", "Member", o.members, false), sel("fund_id", "…or fund", o.funds, false), sel("purchase_id", "Purchase (optional)", o.purchases, false));
  if (type === "opening_balance") f.push(sel("receiver_id", "Amount owed to member", o.members, false), sel("fund_id", "…or fund cash", o.funds, false));
  f.push(
    { name: "amount", label: "Amount (₹)", type: "money", required: true },
    { name: "occurred_at", label: "Date", type: "date", value: todayIST(), required: true },
    { name: "method", label: "Payment method", list: o.methods },
    { name: "reference_no", label: "UPI / bank reference" },
    { name: "description", label: type === "adjustment" ? "Reason" : "Description", full: true, required: type === "adjustment" },
    { name: "is_historical", label: "Historical record (backdated)", type: "checkbox" },
  );
  if (o.finance && OWN.includes(type)) f.push({ name: "verified", label: "Mark as verified", type: "checkbox" });

  return (
    <>
      <label className="field">
        <span>Transaction type</span>
        <select className="input" name="type" value={type} onChange={(e) => setType(e.target.value)}>
          {types.map((t) => <option key={t} value={t}>{TXN_LABEL[t]}</option>)}
        </select>
      </label>
      {type === "repayment" && (
        <label className="field">
          <span>Money came from</span>
          <select className="input" name="source" value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="college">College reimbursement money</option>
            <option value="fund">Common fund</option>
            <option value="external">Other / already settled earlier</option>
          </select>
        </label>
      )}
      {o.finance && OWN.includes(type) && <input type="hidden" name="verified_shown" value="1" />}
      <Inputs key={type + source} fields={f} />
    </>
  );
}

export function TxnDialog({ o, preset = {}, types, label = "Record transaction", title = "Record transaction", className }: {
  o: TxnOptions; preset?: Preset; types?: string[]; label?: string; title?: string; className?: string;
}) {
  const allowed = (types ?? [...OWN, ...FINANCE]).filter((t) => o.finance || OWN.includes(t));
  if (!allowed.length) return null;
  return (
    <FormDialog label={label} title={title} action="recordTxn" submit="Record" className={className}>
      <TxnFields o={o} preset={preset} types={allowed} />
      <p className="text-muted">You can attach payment proof on the next screen. It is optional.</p>
    </FormDialog>
  );
}
