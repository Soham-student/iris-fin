# IRIS Management System (IMS)

The internal tool for the IRIS robotics and engineering club: purchases, who paid what, college reimbursements,
the common fund, bill of materials, inventory, projects and documents, all drawing on one ledger.

Built with Next.js, TypeScript, Tailwind CSS, Supabase (PostgreSQL, Auth, private Storage), Recharts and Lucide
icons. It is meant to be hosted on Vercel.

## Read this first

| Part | How it has been checked |
|---|---|
| Database, money and stock rules, permissions | Automated tests on a real PostgreSQL 16 (`npm test`) |
| Screens and forms | Driven in a real browser with demonstration data |
| Supabase sign-in, invitations and file storage | **Only against a local stand-in** (`tests/stub-supabase.mjs`). Not yet run against a real Supabase project |
| Vercel deployment | **Not done** |
| Backup and restore scripts | Run end to end locally; **not** against a real Supabase project |
| Daily backup workflow for GitHub | **Never run on GitHub** |

So after your first deployment, work through [Checks on the live site](#5-checks-on-the-live-site) before anyone
relies on it.

---

## 1. What you need

- Node.js 22 or newer
- A [Supabase](https://supabase.com) project
- A [Vercel](https://vercel.com) account and a **private** GitHub repository
- PostgreSQL client tools (`pg_dump`, `pg_restore`), same version as your Supabase database or newer (backups only)
- An email sending (SMTP) service, only if you want to invite members by email

It is sensible to keep two Supabase projects: one for trying things with demonstration data, one for real records.

## 2. Set up Supabase

1. Create a project. The **Mumbai (ap-south-1)** region suits a club in India.
2. Copy `.env.example` to `.env.local` and fill it in:

   | Variable | Where to find it |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | Project Settings → API |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | the anon (or publishable) key |
   | `SUPABASE_SERVICE_ROLE_KEY` | the service role (or secret) key. **Keep this private** |
   | `DATABASE_URL` | Connect → **Transaction pooler** (port 6543) |
   | `DIRECT_URL` | Connect → **Session pooler** (port 5432) |
   | `DATABASE_CA` | Database settings → SSL configuration → download the certificate, paste its contents in quotes |
   | `DB_POOL_MAX` | `5` |
   | `APP_URL` | `http://localhost:3000` for now |

   If the database password has characters such as `@ : / #`, percent-encode them in the two connection strings.

3. Create the tables:

   ```bash
   npm ci
   npm run db:migrate
   ```

4. In **Authentication**, turn **off** "Allow new users to sign up". Members get logins from inside the app.
5. Create your own login: Authentication → Users → **Add user** (tick auto-confirm). Then run this once in the
   **SQL Editor**:

   ```sql
   select ims.bootstrap_admin('you@example.com', 'Your Name');
   ```

6. Leave the `ims` schema **out** of the Data API's exposed schemas (that is the default). The app talks to the
   database from its server only.

The migrations create the private storage bucket (`attachments`) themselves.

## 3. Run it on your computer

```bash
npm run dev
```

Open http://localhost:3000 and sign in with the account from step 5.

## 4. Put it online

1. Push this folder to a private GitHub repository and import it in Vercel.
2. Add these environment variables: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
   `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `DATABASE_CA`, `DB_POOL_MAX`, `APP_URL`.
3. Deploy. Then set `APP_URL` to the real address (no trailing slash) and redeploy.
4. `vercel.json` places the server in Mumbai (`bom1`). If your Supabase project is elsewhere, change it to the
   matching region: a server far from its database makes every page slow.
5. In Supabase → Authentication → URL Configuration, set **Site URL** to the same address, and add
   `<address>/auth/confirm` and `<address>/auth/callback` under **Redirect URLs**.
6. `APP_URL` must be the real public address, **not** a `*.vercel.app` preview address. If invitation links open a
   Vercel sign-in page, either `APP_URL`/Site URL still points at such an address, or Vercel's *Deployment
   Protection* is on for it: turn it off for the production domain.

To update later: take a backup, run `npm run db:migrate`, then deploy. Schema changes go in a **new** numbered
file in `supabase/migrations`. Never edit one that has already been applied.

## 5. Checks on the live site

Use a test project or the demonstration data.

- [ ] Sign in, and sign out.
- [ ] Attach a PNG and a PDF to a transaction. Open the preview and download both.
- [ ] Create a login for a second member and sign in as them. They must not be able to open the first member's
      payment proof, even by pasting its address.
- [ ] Change your password under Settings → My account.
- [ ] If you use email invitations: invite yourself at a second address and follow the link.
- [ ] Run `npm run backup` and confirm it reports every file.

## 6. Members and logins

Add a member on the **Members** page, with an email address. New members start as *General Member*. Then:

- **Create login** (member's page) shows a temporary password once. Give it to them and ask them to change it.
- **Create missing logins** (Members page) does the same for everyone who has none.
- Adding a member **with an email address** automatically emails them a link to set their password. The
  member's page also has **Send set-password email** (no login yet) or **Email password reset** (has a login).
  Emails need:
  - your own SMTP service (Authentication → Email → SMTP). Supabase's built-in mailer is for testing and will not
    reach ordinary members;
  - the **Invite user** email template changed so its link is
    `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite`;
  - the **Reset password** template changed the same way, with `&type=recovery`.

- **Delete** (member's page, administrators) removes a member who has no purchases, payments, stock or documents
  on record, together with their login. You cannot delete yourself or the last administrator. Members with
  history must be set to *Archived* instead, so financial records are never lost.

  Migrations 0009 (claims before payment), 0010 (delete member), both 0011 files (read-only members; members see only their own records), 0012 (events and club budget) and 0013 (per-bill contributions) must be applied: `npm run db:migrate`.

  Some mail scanners open links before the person does, which uses them up. If that happens, use a temporary
  password instead.

People can also use **Forgot password?** on the sign-in page. The email link opens `/auth/confirm` (one button, so mail
scanners cannot use the link up) and then `/set-password`.

**Sign in with Google** works only for members who already have a login, with the same email address (sign-ups
stay off). One-time setup: create an OAuth client in Google Cloud (authorised redirect URI:
`https://<project>.supabase.co/auth/v1/callback`), enable the Google provider in Supabase → Authentication →
Providers. After deploying, test it with a member who has a login and one who does not: whether Supabase links a
Google identity to an existing user while sign-ups are off has not been confirmed. If it is refused, the sign-in
page says so and the password still works.

When someone leaves, set their status to *Graduated*, *Alumni*, *Inactive* or *Archived*. Their history, proofs and
balances stay, and they can no longer use the app.

### Roles

Members can hold several. Edit them, and purchase approval limits, under Settings → Roles and approvals.

| Role | Can, out of the box |
|---|---|
| Administrator | Everything |
| Treasurer | See and record money, verify payments, reimbursements, approve purchases up to ₹5,000 |
| Procurement Manager | Purchases, suppliers, invoices |
| Inventory Manager | Stock, deliveries, bill of materials |
| General Member | **Read-only**, except recording their own payments and uploading proofs. Sees only the purchases, payments and claims they are part of, plus projects and inventory |
| Project Lead | Projects and bill of materials |
| Auditor | Read-only view of money, documents and the activity log |
| Faculty Coordinator | Read-only view of money and the activity log |

Requesting a purchase or a reimbursement needs the separate *Request purchases* permission (Settings → Roles): give it to a role if some
members should raise requests. Borrowing tools, BOM edits and project edits need *Manage stock*, *Edit any BOM* and
*Manage projects*.

Two club policies are switches under Settings → Organisation: whether members see each other's contribution totals
(off) and whether every member may open payment screenshots (off).

## 7. Bringing in old records

Settings → Data → **Import CSV or Excel**. The first row must be the column names. At most 2,000 rows and 3.5 MB
per file. Dates are `DD/MM/YYYY`. A member is identified by email or member ID.

| File | Columns |
|---|---|
| members | `full_name, email, phone, roll_no, department, year, club_title, batch, joined_on` |
| components | `name, category, specs, unit, unit_cost, location, min_stock, opening_qty, is_tool` |
| purchases | `ref, date, supplier, invoice_no, project, item, qty, unit_price, paid_by, paid_amount, payment_date, reference_no` |
| deposits | `member, fund, amount, date, method, reference_no` |
| opening_balances | `member, fund, amount, as_of` (fill `member` **or** `fund`) |
| bom | `project, part_name, part_id, subsystem, required_qty, est_unit_cost, priority, supplier, link, notes` |

Suggested order: members, components, projects (create these on screen), then money.

- In **purchases**, rows sharing a `ref` become one purchase. Each row may add an item, a payment, or both.
- An **opening balance** is what was owed to a member, or held in a fund, on that date. Do not also enter the older
  payments that make it up: the app refuses ones that would be counted twice.
- Importing the same file again skips what is already there.
- Missing proofs are fine. Imported payments stay **unverified** until a treasurer verifies them.

### Demonstration data

Settings → Data → **Load demo data** adds 10 fictional members and sample records (only while there are no real
purchases, parts or transactions). A banner shows while it is loaded. To remove it, type `DELETE DEMO DATA` in the
same place. **Everything recorded while demo mode is on is removed with it**, so clear it before entering real
records.

## 8. How the money figures work

| Entry | Effect |
|---|---|
| Personal advance | A member paid a supplier. Expenditure goes up; the club owes that member |
| Member-to-member transfer | Moves part of what is owed from one member to another. Expenditure unchanged |
| Fund deposit | Money into the common fund. Not expenditure, and separate from advances |
| Fund purchase | Expenditure goes up; reimbursement for it goes back to the fund |
| College receipt | Money arrived from the college. **Nobody is repaid yet** |
| Repayment / fund restoration | The money actually going back to the member or fund |

Only verified payments can be repaid. A verified entry is never deleted: it is reversed, with a reason, and both
stay visible. **Ledger → Reconciliation** runs integrity checks. **Ledger → By year** summarises financial and
academic years, with balances carried forward.

## 9. Backup and restore

A backup holds the database, the logins (with password hashes) and every uploaded file. Treat it as confidential.
On Supabase's Free plan, do not count on any automatic backup, and note that idle projects are paused.

### By hand

```bash
npm run backup                 # writes backups/<date-time>/
```

### Automatically

`.github/workflows/backup.yml` makes an encrypted backup every night and keeps it for 30 days. In the repository,
add the secrets named at the top of that file, set `PG_MAJOR` to your database's major version, then start it once
from the Actions tab and check that it succeeds. Keep the passphrase somewhere safe: without it the backup is
useless. Download a copy to a second place now and then.

To open a downloaded backup:

```bash
gpg -d ims-backup.tar.gz.gpg | tar -xzf -      # creates out/
```

### Restoring

1. Create a **new, empty** Supabase project. Do not run migrations on it.
2. Point `.env.local` at the new project.
3. `npm run restore <backup folder>`. It refuses to overwrite existing data, and compares record counts.
4. Redo the dashboard settings, which are not part of a backup (sign-ups off, Site URL, SMTP, email template).
5. Point Vercel at the new project and redeploy.

Practise this once before you need it.

## 10. Speed with a large club

Measured with 1,000 members, 105,000 transactions, 25,000 purchases and 10,000 documents, on a single 2-core machine
that was running the database, the app and the load generator together, with no network delay:

| | Result |
|---|---|
| Overview, one user | 0.7–0.8 s |
| Most other pages, one user | under 0.5 s |
| Documents page for a general member | 1.4 s |
| 100 people, a page every ~5 s | median 3.3 s, 95% within 5 s, no errors |
| 100 people clicking without pause | median 7.7 s, 14 pages a second, no errors |
| 500 payments submitted at once, each sent twice | 250 recorded, no duplicates, 1.4 s |

The target of 100 active users feeling quick was **not** met on that machine. Vercel adds web servers as load grows,
so the database is likely to be the limit, but this has not been measured. A club of 10 is far below any of this.

That data set took 380 MB; the Supabase Free plan allows 500 MB (check current limits).

## 11. Limits, and what is not built

- One club per installation. There is no separation between several organisations.
- Departments and subteams organise and filter members. **Permissions are club-wide**: there is no "head of one
  department" who sees only that department. Project leads can edit their own project and its bill of materials.
- Screens use hand-written components in the shadcn style, not the shadcn/ui library.
- No background jobs or caching layer. Large imports must be split.
- Uploaded originals are kept unchanged, as proof. Only thumbnails are compressed.
- No error monitoring service: look at the Vercel and Supabase logs.
- No email notifications, QR codes, offline/installable app, attendance, tasks or recruitment.
- One bill-of-materials line per part per project.
- `npm audit` reports advisories (two rated high) in packages that come with the spreadsheet library, `exceljs`. As
  far as the code shows, the affected functions are not ones the app calls: it reads and writes spreadsheets in
  memory and never unpacks them to disk. Do **not** run `npm audit fix --force`, which installs a much older
  `exceljs`. Recheck when `exceljs` is updated.
- Date boxes follow your browser's language setting; everything displayed is `DD/MM/YYYY` in Indian time.
- Abandoned uploads can leave unused files in storage.
- Rate limiting is basic: 10 sign-in attempts per email and 50 per network address in 10 minutes (a whole campus may
  share one address), and 120 changes a minute per person.

## 12. For developers

```
app/                  pages, server actions, file and export routes
components/           shared UI
lib/                  database access, auth, imports, statements, queries
supabase/migrations/  schema, ledger and stock rules, row level security, demo data
scripts/              migrate, backup, restore
tests/                automated tests, and local stand-ins for testing only
```

A modular monolith. The rules that matter (balances, stock, permissions) live in PostgreSQL functions and row level
security, so they hold no matter which screen calls them. Money is stored as whole paise.

**Tests** need a local PostgreSQL you can create databases in (default
`postgres://postgres:postgres@localhost:5432`; set `PGADMIN` to change it). They drop and recreate `ims_test`.

```bash
npm run typecheck
npm test
```

**Running the app without Supabase**, for development only:

```bash
bash tests/reset-db.sh ims_app
node tests/stub-supabase.mjs &          # pretend Auth and Storage; files live in memory
source tests/app-env.sh
npm run dev
```

The stand-in has no security at all. Never deploy it or point real data at it. To get a first login there, insert a
row into `auth.users` (`email`, `password`) and run `ims.bootstrap_admin` as above.
