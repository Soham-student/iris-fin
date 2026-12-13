/** Turns database errors into messages a club member can act on, without leaking internals. */
export function friendly(e: any): string {
  if (e?.constraint === "txn_reference_once") return "This payment reference is already recorded with the same amount.";
  if (e?.constraint === "purchases_invoice_once") return "This invoice number is already recorded for that supplier.";
  if (e?.constraint === "stock_never_negative") return "That would make available stock negative.";
  switch (e?.code) {
    case "P0001": return e.message;
    case "42501": return /row-level security|permission denied/.test(e.message) ? "You do not have permission for this action." : e.message;
    case "23505": return "A record with these details already exists.";
    case "23503": return "This record is linked to other records, so it cannot be changed that way.";
    case "23502": return "A required field is missing.";
    case "23514": case "22P02": case "22003": case "22007": case "22008": return "One of the values is not valid.";
  }
  if (e instanceof Error && !(e as any).code) return e.message;
  console.error(e);
  return "Something went wrong. Please try again.";
}
