"use client";
import { useState } from "react";
import { ActionForm, Inputs, type Field } from "./form";
import { money } from "@/lib/format";

export type Item = { id?: string; name: string; qty: string; price: string; url: string; component_id?: string | null; bom_entry_id?: string | null };
type Component = { id: string; name: string; unit_cost_paise: number };
const blank = (): Item => ({ name: "", qty: "1", price: "", url: "" });
const paise = (v: string) => Math.round((Number(v.replace(/,/g, "")) || 0) * 100);

export function PurchaseEditor({ id, header, items, components, extras }: {
  id?: string; header: Field[]; items?: Item[]; components: Component[]; extras: { gst: string; shipping: string; discount: string };
}) {
  const [rows, setRows] = useState<Item[]>(items?.length ? items : [blank()]);
  const [x, setX] = useState(extras);
  const set = (i: number, patch: Partial<Item>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const byName = (name: string) => components.find((c) => c.name.toLowerCase() === name.toLowerCase());
  const subtotal = rows.reduce((t, r) => t + Math.round((Number(r.qty) || 0) * paise(r.price)), 0);
  const total = subtotal + paise(x.gst) + paise(x.shipping) - paise(x.discount);

  return (
    <ActionForm action="savePurchase" hidden={{ id, items: JSON.stringify(rows) }} submit={id ? "Save changes" : "Create purchase"}>
      <Inputs fields={header} />
      <div className="overflow-x-auto rounded-md border border-line">
        <table className="tbl min-w-[640px]">
          <thead><tr><th>Component</th><th>Product link</th><th className="w-24">Qty</th><th className="w-32">Unit price (₹)</th><th className="num w-28">Amount</th><th className="w-8" /></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td><input className="input" aria-label="Component" list="parts" value={r.name} onChange={(e) => {
                  const hit = byName(e.target.value);
                  set(i, { name: e.target.value, component_id: hit?.id ?? (r.bom_entry_id ? r.component_id : null), price: hit && !r.price ? String(hit.unit_cost_paise / 100) : r.price });
                }} /></td>
                <td><input className="input" aria-label="Product link" type="url" value={r.url} onChange={(e) => set(i, { url: e.target.value })} /></td>
                <td><input className="input" aria-label="Quantity" type="number" min="0" step="any" value={r.qty} onChange={(e) => set(i, { qty: e.target.value })} /></td>
                <td><input className="input" aria-label="Unit price" inputMode="decimal" value={r.price} onChange={(e) => set(i, { price: e.target.value })} /></td>
                <td className="num">{money(Math.round((Number(r.qty) || 0) * paise(r.price)))}</td>
                <td><button type="button" className="btn btn-sm" aria-label="Remove item" disabled={rows.length === 1} onClick={() => setRows(rows.filter((_, j) => j !== i))}>✕</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <datalist id="parts">{components.map((c) => <option key={c.id} value={c.name} />)}</datalist>
      </div>
      <div><button type="button" className="btn" onClick={() => setRows([...rows, blank()])}>Add item</button></div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(["gst", "shipping", "discount"] as const).map((k) => (
          <label key={k} className="field"><span>{k === "gst" ? "GST" : k[0].toUpperCase() + k.slice(1)} (₹)</span>
            <input className="input" name={k} inputMode="decimal" value={x[k]} onChange={(e) => setX({ ...x, [k]: e.target.value })} /></label>
        ))}
        <div className="field"><span>Total payable</span><span className="text-[17px] font-semibold text-text">{money(total)}</span></div>
      </div>
    </ActionForm>
  );
}
