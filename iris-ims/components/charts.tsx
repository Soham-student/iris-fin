// Plain server-rendered bars (no chart library, no client script), so they show up everywhere, even before scripts load.
const rupees = (p: number) => "₹" + Math.round(p / 100).toLocaleString("en-IN");
const short = (p: number) => {
  const r = p / 100;
  return r >= 100000 ? `₹${+(r / 100000).toFixed(1)}L` : r >= 1000 ? `₹${+(r / 1000).toFixed(1)}k` : `₹${Math.round(r)}`;
};

export function Bars({ data, horizontal }: { data: { label: string; value: number }[]; horizontal?: boolean }) {
  const rows = (data ?? []).map((d) => ({ label: String(d.label), value: Number(d.value) || 0 }));
  const max = Math.max(...rows.map((r) => r.value), 0);
  if (!max) return <div className="px-3 py-10 text-center text-muted">No data yet.</div>;

  if (horizontal)
    return (
      <ul className="flex flex-col gap-3 p-4" role="list">
        {rows.map((r) => (
          <li key={r.label} className="grid grid-cols-[minmax(5rem,9rem)_1fr_auto] items-center gap-2" title={`${r.label}: ${rupees(r.value)}`}>
            <span className="truncate text-[13px]">{r.label}</span>
            <span className="h-2.5 overflow-hidden rounded-full bg-hover">
              <span className="block h-full rounded-full bg-accent" style={{ width: `${Math.max((r.value / max) * 100, r.value ? 1.5 : 0)}%` }} />
            </span>
            <span className="w-14 text-right text-[13px] font-medium">{short(r.value)}</span>
          </li>
        ))}
      </ul>
    );

  return (
    <div className="flex h-64 items-stretch gap-1.5 px-4 pb-4 pt-5" role="list">
      {rows.map((r) => (
        <div key={r.label} role="listitem" className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1.5" title={`${r.label}: ${rupees(r.value)}`}>
          <span className="text-[12.5px] leading-none font-medium whitespace-nowrap">{r.value ? short(r.value) : ""}</span>
          <div className="flex w-full flex-1 items-end justify-center border-b border-line-strong">
            <div className="w-full max-w-10 rounded-t-md bg-accent" style={{ height: `${Math.max((r.value / max) * 100, r.value ? 2 : 0)}%` }} />
          </div>
          <span className="text-[12.5px] leading-none text-muted">{r.label.split(" ")[0]}</span>
        </div>
      ))}
    </div>
  );
}
