/** Invoice and reimbursement status are derived from records, never typed in by hand. */
export const invoiceStatus = (p: any): [string, string] =>
  p.has_invoice ? ["verified", "Attached"] : p.invoice_not_required ? ["archived", "Not available"] : ["missing", "Missing"];

export const reimbStatus = (p: any): [string, string] =>
  !p.claimed_paise ? ["requested", "Not claimed"]
  : p.reimbursed_paise >= p.claimed_paise ? ["paid", "Reimbursed"]
  : p.reimbursed_paise > 0 ? ["partial", "Partly reimbursed"]
  : ["submitted", "In claim"];
