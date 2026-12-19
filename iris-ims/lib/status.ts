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
