"use client";
import { useState } from "react";
import { ActionForm, Modal } from "./form";
import { money, toPaise } from "@/lib/format";

type Person = { key: string; label: string; bears: number }; // key: member id, or "fund:<id>"

const paise = (v: string) => { try { return v.trim() ? toPaise(v) : 0; } catch { return NaN; } };
const rupees = (p: number) => (p / 100).toFixed(2);

/** Who bears how much of one purchase. Equal split, or type each share. The buyer is the person who placed the order. */
export function SplitPurchase({ purchaseId, title, total, buyer, people, methods, today }: {
  purchaseId: string; title: string; total: number; buyer: string; people: Person[]; methods: string[]; today: string;
}) {
  const [who, setWho] = useState(buyer);
  const [amt, setAmt] = useState<Record<string, string>>(() =>
    Object.fromEntries(people.filter((p) => p.bears > 0).map((p) => [p.key, rupees(p.bears)])));
  const picked = Object.keys(amt);
  const sum = picked.reduce((t, k) => t + (paise(amt[k]) || 0), 0);
  const toggle = (k: string) => setAmt((a) => { const { [k]: gone, ...rest } = a; return gone === undefined ? { ...rest, [k]: "" } : rest; });
  const equal = () => {
    const n = picked.length;
    if (!n) return;
    const each = Math.floor(total / n), extra = total - each * n;
    const first = picked.includes(who) ? who : picked[0];          // the odd paise go to the buyer
    setAmt(Object.fromEntries(picked.map((k) => [k, rupees(each + (k === first ? extra : 0))])));
  };

  return (
    <Modal label="Split this purchase" title={`Who bears the cost of ${title}?`} className="btn btn-primary" wide>
      <ActionForm action="splitPurchase" hidden={{ purchase_id: purchaseId, buyer_id: who }} submit="Save split" className="p-4">
        <p className="text-muted">
          Tick everyone who shares the cost. Each person is repaid only their own share, even if one person paid the supplier for all.
          Money already recorded is not recorded twice.
        </p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <label className="field"><span>Placed the order</span>
            <select className="input" value={who} onChange={(e) => setWho(e.target.value)} required>
              <option value="">—</option>
              {people.filter((p) => !p.key.startsWith("fund:")).map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select></label>
          <label className="field"><span>Date</span><input className="input" type="date" name="occurred_at" defaultValue={today} required /></label>
          <label className="field"><span>Method</span><input className="input" name="method" list="split-methods" />
            <datalist id="split-methods">{methods.map((m) => <option key={m} value={m} />)}</datalist></label>
        </div>
        <div className="flex items-center justify-between">
          <b>Shares</b>
          <button type="button" className="btn btn-sm" onClick={equal} disabled={!picked.length}>Split equally between ticked</button>
        </div>
        <div className="max-h-72 overflow-y-auto rounded-md border border-line">
          {people.map((p) => (
            <label key={p.key} className="grid grid-cols-[auto_1fr_9rem] items-center gap-2 border-b border-line px-2 py-1 last:border-b-0">
              <input type="checkbox" checked={p.key in amt} onChange={() => toggle(p.key)} aria-label={`Include ${p.label}`} />
              <span>{p.label}{p.key === who && <span className="text-muted"> · buyer</span>}{p.bears > 0 && <span className="text-muted"> · {money(p.bears)} recorded</span>}</span>
              <input className="input num" inputMode="decimal" placeholder="₹ 0.00" aria-label={`Share of ${p.label}`}
                name={p.key in amt ? `amt_${p.key}` : undefined} disabled={!(p.key in amt)}
                value={amt[p.key] ?? ""} onChange={(e) => setAmt({ ...amt, [p.key]: e.target.value })} />
            </label>
          ))}
        </div>
        <p className={sum === total ? "text-[var(--ok)]" : sum > total ? "text-[var(--bad)]" : "text-[var(--warn)]"}>
          Allocated {money(sum)} of {money(total)}
          {sum < total && ` · ${money(total - sum)} not yet assigned to anyone and will not be repaid to anyone`}
          {sum > total && " · more than the purchase total"}
        </p>
        <label className="flex gap-2"><input type="checkbox" name="verified" /> I have checked these payments (mark verified)</label>
      </ActionForm>
    </Modal>
  );
}
