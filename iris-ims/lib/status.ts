/** Invoice and reimbursement status are derived from records, never typed in by hand. */
export const invoiceStatus = (p: any): [string, string] =>
  p.has_invoice
    ? ["verified", "Attached"]
    : p.invoice_not_required
      ? ["archived", "Not available"]
      : ["missing", "Missing"];

export const reimbStatus = (p: any): [string, string] =>
  p.reimbursed_paise > 0
    ? ["paid", "Reimbursed"]
    : ["unpaid", "Not reimbursed"];

/** Where one person's money for one purchase stands. The number is the step reached, out of REIMB_STEPS. */
export const REIMB_STEPS = ["Submitted", "Payment checked", "Claimed from college", "Paid back"];
export function reimbStage(r: {
  paid: number; returned: number; due: number; pending: boolean; rejected: boolean; claim_stage: string | null;
}): { tone: string; text: string; step: number } {
  if (r.paid <= 0) return r.rejected ? { tone: "rejected", text: "Rejected", step: 0 } : { tone: "reversed", text: "Reversed", step: 0 };
  if (r.due <= 0) return { tone: "paid", text: "Paid back", step: 4 };
  if (r.returned > 0) return { tone: "partial", text: "Partly paid back", step: 3 };
  if (r.pending) return { tone: "pending", text: "Being checked", step: 1 };
  switch (r.claim_stage) {
    case null: return { tone: "approved", text: "Payment checked", step: 2 };
    case "documents_pending": case "ready": return { tone: "approved", text: "Claim being prepared", step: 2 };
    case "submitted": case "under_review": return { tone: "submitted", text: "With the college", step: 3 };
    case "approved": return { tone: "submitted", text: "Approved by college", step: 3 };
    default: return { tone: "submitted", text: "College has paid", step: 3 };
  }
}
