# IRIS IMS: Quickstart

Get the IRIS Management System running, then learn the five things people do with it. The full guide is [README.md](README.md).

## 1. What you need

- Node.js 22 or newer
- A [Supabase](https://supabase.com) project (use a separate one for trying things out)
- A [Vercel](https://vercel.com) account and a private GitHub repository (only to put it online)

## 2. Set up (about 10 minutes)

1. Copy `.env.example` to `.env.local` and fill in the Supabase keys and connection strings. The README (section 2) says where each value is.
2. In Supabase → Authentication, turn **off** "Allow new users to sign up".
3. Install and create the tables:

   ```bash
   npm ci
   npm run db:migrate
   ```

4. In Supabase → Authentication → Users, **Add user** for yourself (tick auto-confirm). Then run this once in the SQL Editor:

   ```sql
   select ims.bootstrap_admin('you@example.com', 'Your Name');
   ```

5. Start it and sign in at http://localhost:3000:

   ```bash
   npm run dev
   ```

Optional: **Settings → Data → Load demo data** fills the app with fictional members and records so you can look around. Remove it before real use.

## 3. Who can do what

| Role | Can |
|---|---|
| Administrator | Everything |
| Treasurer | Record and verify money, claims and reimbursements |
| Procurement Manager | Purchases and suppliers |
| Inventory Manager | Stock and the bill of materials |
| General Member | **Read-only**, except recording their own payments and uploading proofs |

- To let a role raise purchase requests, give it **Request purchases** under Settings → Roles and approvals.
- Add a member on the **Members** page with their email. They get an email to set a password, or use **Create login** to hand out a temporary one.

## 4. The five everyday jobs

**Record a purchase.** Purchases → New purchase. Add the items, GST and shipping. Attach the PDF bill.

**Split a group purchase.** Open the purchase → **Split this purchase**. Choose who placed the order, tick everyone who shares the cost, then use **Split equally** or type each share. The shares must add up to the total. Each person is repaid only their own share, even if one person paid the supplier for everything. Then **verify** each payment in the ledger.

**Claim from the college.** Reimbursements → New claim → tick the purchases. Move the claim through its stages (ready, submitted, approved). Under *Update stage*, set the approved amount if it is lower than claimed.

**Record the money received.** On the claim, **Record money received**. This does not repay anyone yet.

**Repay people.** On the claim, review **Suggested distribution**, edit if needed, then **Confirm** after the money has actually been transferred. Unverified shares are listed and left out until you verify them.

The app only **records**. It never sends money.

## 5. Sign-in options

- **Password**, or **Forgot password?** on the sign-in page.
- **Continue with Google**, for members who already have a login with the same email. One-time setup: create an OAuth client in Google Cloud (redirect URI `https://<project>.supabase.co/auth/v1/callback`) and enable the Google provider in Supabase → Authentication → Providers.

## 6. Putting it online (checklist)

- [ ] Push to a private GitHub repo, import in Vercel, add the environment variables from `.env.example`.
- [ ] Set `APP_URL` to the **real public address** (no trailing slash, not a `*.vercel.app` preview address), then redeploy.
- [ ] Supabase → Authentication → URL Configuration: **Site URL** = the same address; add `<address>/auth/confirm` and `<address>/auth/callback` under Redirect URLs.
- [ ] Set the **Invite user** and **Reset password** email templates so the link is `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite` (and `&type=recovery`). Use your own SMTP service.
- [ ] Turn off Vercel *Deployment Protection* for the production domain, or invitation links open a Vercel sign-in page.
- [ ] Take a backup before upgrading, then `npm run db:migrate`.
- [ ] Test: sign in, invite yourself at a second address, try Google sign-in, attach a proof, run `npm run backup`.

## 7. Developers

```bash
npm run typecheck    # TypeScript
npm test             # needs a local PostgreSQL you can create databases in
```

Tests drop and recreate `ims_test`; set `PGADMIN` (for example `postgres://postgres:postgres@localhost:5432`) if yours differs. Schema changes go in a **new** numbered file in `supabase/migrations`; never edit one that has already been applied.

To run without Supabase for development only, see README section 12. That stand-in has no security: never point real data at it.
