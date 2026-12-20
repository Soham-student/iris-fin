# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
- **Admins and treasurers** of the IRIS robotics and engineering club. They record purchases, member payments, college reimbursement claims and stock, mostly on a desktop, in sessions of several minutes of dense data entry and checking. Confirmed.
- **Ordinary members** who mostly check their own contributions, balances, purchases and inventory, often on a phone. Read-only apart from recording their own payments. Confirmed.
- Auditors and faculty coordinators see money and the activity log read-only.

## Product Purpose
The club's internal management system (IMS): purchases, who paid what, group-funded purchases split per person, college reimbursements, the common fund, bill of materials, inventory, projects, documents, all on one ledger. Success: every member's money is recorded correctly and fairly, and the treasurer can trust the figures. Money is stored in paise; verified entries are reversed, never edited.

## Positioning
An organisation's own back-office tool, in the register of an ERP or finance-office system, not a consumer app: the record is the product.

## Operating Context
Hosted on Vercel with Supabase (PostgreSQL, Auth, private storage). Used inside a college club; figures in rupees (Indian digit grouping), dates DD/MM/YYYY, India Standard Time.

## Capabilities and Constraints
- Roles and permissions are enforced in the database; the interface must hide or disable what a role cannot do (member = read-only plus own payments).
- Sign-in by password, forgot-password email, and Google for existing members; accounts are created by an admin.
- Light and dark themes exist today and should stay.
- Existing component APIs (`PageHeader`, `Panel`, `Stats`, `Table`, `Badge`, form dialogs) are used by every page.

## Brand Commitments
Name "IRIS Management System"; logo is the two-letter mark (or an uploaded logo). Tone chosen by the user: modern but still serious.

## Evidence on Hand
Demonstration data (fictional members, labelled as demo) can be loaded from Settings. No real testimonials, logos or screenshots of production exist; none are to be invented.

## Product Principles
1. The numbers are the interface: tabular figures, clear alignment, status always legible.
2. Show what a role may do and nothing else; read-only is a first-class state, not a broken one.
3. Familiar enterprise patterns over invention: sidebar grouped by function, breadcrumbs, dense tables, inline filters.
4. Every money screen says who, how much, and what is still owed.

## Accessibility & Inclusion
Keyboard operable, visible focus, AA contrast in both themes. Members on phones need touch-sized controls and tables that scroll or collapse.
