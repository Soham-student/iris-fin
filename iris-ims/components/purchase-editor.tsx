"use client";
import { useState } from "react";
import { ActionForm, Inputs, type Field } from "./form";
import { money } from "@/lib/format";

export type Item = {
  id?: string;
  name: string;
  qty: string;
  price: string;
  url: string;
  component_id?: string | null;
  bom_entry_id?: string | null;
};
type Component = { id: string; name: string; unit_cost_paise: number };
const blank = (): Item => ({ name: "", qty: "1", price: "", url: "" });
const paise = (v: string) =>
  Math.round((Number(v.replace(/,/g, "")) || 0) * 100);

export function PurchaseEditor({
  id,
  header,
  items,
  components,
  extras,
  members = [],
  participants = [],
}: {
  members?: [string, string][];
  participants?: string[];
  id?: string;
  header: Field[];
  items?: Item[];
  components: Component[];
  extras: { cgst: string; sgst: string; shipping: string; discount: string };
}) {
  const [rows, setRows] = useState<Item[]>(items?.length ? items : [blank()]);
  const [x, setX] = useState(extras);
  const [picked, setPicked] = useState<string[]>(participants);
  const set = (i: number, patch: Partial<Item>) =>
    setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const byName = (name: string) =>
    components.find((c) => c.name.toLowerCase() === name.toLowerCase());
  const subtotal = rows.reduce(
    (t, r) => t + Math.round((Number(r.qty) || 0) * paise(r.price)),
    0,
  );
  const cgst = Number(x.cgst) || 0;
  const sgst = Number(x.sgst) || 0;
  const gst = Math.round((subtotal * (cgst + sgst)) / 100);
  const total = subtotal + gst + paise(x.shipping) - paise(x.discount);

  return (
    <ActionForm
      action='savePurchase'
      hidden={{
        id,
        items: JSON.stringify(rows),
        shipping: x.shipping,
        discount: x.discount,
      }}
      submit={id ? "Save changes" : "Create purchase"}>
      <Inputs fields={header} />
      {members.length > 0 && (
        <fieldset className='rounded-md border border-line p-4'>
          <legend className='px-1 text-[12.5px] font-medium'>
            Who is chipping in for this bill?
          </legend>
          <input type='hidden' name='participants_shown' value='1' />
          <p className='mb-2 text-[12.5px] text-muted'>
            The bill is divided equally between the people you tick
            {picked.length > 0 && total > 0
              ? ` — about ${money(Math.round(total / picked.length))} each`
              : ""}
            . You can add someone later and the shares are recalculated.
          </p>
          <div className='grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3'>
            {members.map(([v, l]) => (
              <label key={v} className='flex items-center gap-2'>
                <input
                  type='checkbox'
                  name='participant'
                  value={v}
                  checked={picked.includes(v)}
                  onChange={(e) =>
                    setPicked(
                      e.target.checked
                        ? [...picked, v]
                        : picked.filter((x) => x !== v),
                    )
                  }
                />
                {l}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <label className='field max-w-xl'>
        <span>PDF invoice (optional, up to 3 MB)</span>
        <input
          className='input py-1'
          type='file'
          name='invoice_pdf'
          accept='application/pdf,.pdf'
        />
        <span>
          It will be stored privately in Supabase Storage and attached to this
          purchase.
        </span>
      </label>
      <div className='overflow-x-auto rounded-md border border-line'>
        <table className='tbl min-w-[640px]'>
          <thead>
            <tr>
              <th>Product</th>
              <th className='w-24'>Qty</th>
              <th className='w-32'>Unit price (₹)</th>
              <th className='num w-28'>Amount</th>
              <th className='w-8' />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td>
                  <input
                    className='input'
                    aria-label='Component'
                    list='parts'
                    value={r.name}
                    onChange={(e) => {
                      const hit = byName(e.target.value);
                      set(i, {
                        name: e.target.value,
                        component_id:
                          hit?.id ?? (r.bom_entry_id ? r.component_id : null),
                        price:
                          hit && !r.price
                            ? String(hit.unit_cost_paise / 100)
                            : r.price,
                      });
                    }}
                  />
                </td>
                <td>
                  <input
                    className='input'
                    aria-label='Quantity'
                    type='number'
                    min='0'
                    step='any'
                    value={r.qty}
                    onChange={(e) => set(i, { qty: e.target.value })}
                  />
                </td>
                <td>
                  <input
                    className='input'
                    aria-label='Unit price'
                    inputMode='decimal'
                    value={r.price}
                    onChange={(e) => set(i, { price: e.target.value })}
                  />
                </td>
                <td className='num'>
                  {money(Math.round((Number(r.qty) || 0) * paise(r.price)))}
                </td>
                <td>
                  <button
                    type='button'
                    className='btn btn-sm'
                    aria-label='Remove item'
                    disabled={rows.length === 1}
                    onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <datalist id='parts'>
          {components.map((c) => (
            <option key={c.id} value={c.name} />
          ))}
        </datalist>
      </div>
      <div>
        <button
          type='button'
          className='btn'
          onClick={() => setRows([...rows, blank()])}>
          Add product
        </button>
      </div>
      <div className='grid grid-cols-2 gap-3 sm:grid-cols-4'>
        {(["cgst", "sgst"] as const).map((k) => (
          <label key={k} className='field'>
            <span>{k.toUpperCase()} (%)</span>
            <input
              className='input'
              name={`${k}_percent`}
              type='number'
              min='0'
              max='100'
              step='0.01'
              inputMode='decimal'
              value={x[k]}
              onChange={(e) => setX({ ...x, [k]: e.target.value })}
            />
          </label>
        ))}
        <div className='field'>
          <span>CGST + SGST</span>
          <span>{money(gst)}</span>
        </div>
        <div className='field'>
          <span>Total payable</span>
          <span className='text-[17px] font-semibold text-text'>
            {money(total)}
          </span>
        </div>
      </div>
    </ActionForm>
  );
}
