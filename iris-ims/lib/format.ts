const TZ = "Asia/Kolkata";

export function money(paise: number | null | undefined) {
  const v = Number(paise || 0);
  const s = (Math.abs(v) / 100).toLocaleString("en-IN", { minimumFractionDigits: v % 100 ? 2 : 0, maximumFractionDigits: 2 });
  return (v < 0 ? "-₹" : "₹") + s;
}

/** "1,234.5" -> 123450 without floating point arithmetic. */
export function toPaise(input: unknown): number {
  const s = String(input ?? "").replace(/[,₹\s]/g, "");
  const m = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) throw new Error(`"${input}" is not a valid amount.`);
  return Number(m[1]) * 100 + Number((m[2] || "").padEnd(2, "0"));
}

const dmy = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" });
export function fmtDate(d: string | Date | null | undefined) {
  if (!d) return "—";
  if (typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)) return d.split("-").reverse().join("/");
  return dmy.format(new Date(d));
}
export const fmtDateTime = (d: string | Date) =>
  `${fmtDate(new Date(d))} ${new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(new Date(d))}`;

export const todayIST = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
export const nowIST = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: TZ, dateStyle: "short", timeStyle: "short" }).format(new Date()).replace(" ", "T");
/** Value of a datetime-local input, read as Indian Standard Time. */
export const fromIST = (v: string) => (v ? `${v}:00+05:30` : null);

export const nice = (s: string) => (s ? s[0].toUpperCase() + s.slice(1).replace(/_/g, " ") : "");
export const qty = (n: number) => Number(n).toLocaleString("en-IN", { maximumFractionDigits: 3 });

export const TXN_LABEL: Record<string, string> = {
  advance: "Personal purchase advance",
  member_transfer: "Member-to-member transfer",
  fund_deposit: "Common fund deposit",
  fund_purchase: "Common fund purchase",
  college_receipt: "College reimbursement received",
  repayment: "Repayment to member",
  fund_restore: "Reimbursement credited to fund",
  supplier_refund: "Supplier refund",
  fund_withdrawal: "Common fund withdrawal",
  adjustment: "Financial adjustment",
  opening_balance: "Opening balance",
};
