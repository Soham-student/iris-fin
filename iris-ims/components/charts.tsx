"use client";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const rupees = (p: number) => "₹" + Math.round(p / 100).toLocaleString("en-IN");
const short = (p: number) => { const r = p / 100; return r >= 100000 ? `₹${+(r / 100000).toFixed(1)}L` : r >= 1000 ? `₹${+(r / 1000).toFixed(1)}k` : `₹${r}`; };

export function Bars({ data, horizontal }: { data: { label: string; value: number }[]; horizontal?: boolean }) {
  if (!data.some((d) => d.value)) return <div className="px-3 py-10 text-center text-muted">No data yet.</div>;
  const tick = { fontSize: 11, fill: "var(--muted)" };
  return (
    <div className="p-2" style={{ height: horizontal ? Math.max(140, data.length * 26 + 20) : 200 }}>
      <ResponsiveContainer>
        <BarChart data={data} layout={horizontal ? "vertical" : "horizontal"} margin={{ left: 0, right: 8 }}>
          {horizontal ? (
            <>
              <XAxis type="number" tickFormatter={short} tick={tick} axisLine={false} tickLine={false} />
              <YAxis type="category" dataKey="label" width={120} tick={tick} axisLine={false} tickLine={false} interval={0} />
            </>
          ) : (
            <>
              {/* every bar labelled: the year is left to the tooltip so twelve months fit on a phone */}
              <XAxis dataKey="label" interval={0} tickFormatter={(l: string) => l.split(" ")[0]} tick={tick} axisLine={false} tickLine={false} />
              <YAxis tickFormatter={short} width={48} tick={tick} axisLine={false} tickLine={false} />
            </>
          )}
          <Tooltip formatter={(v) => [rupees(Number(v)), "Amount"]} cursor={{ fill: "var(--hover)" }} contentStyle={{ background: "var(--panel)", border: "1px solid var(--line)", fontSize: 12 }} />
          <Bar dataKey="value" fill="var(--accent)" maxBarSize={28} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
