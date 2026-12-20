import { createHash, randomBytes, randomUUID } from "node:crypto";
import { withUser, type Q } from "./db";
import type { requireSession } from "./auth";
import { adminClient, userClient, BUCKET } from "./supabase";
import { dateToTs, toPaise, money } from "./format";
import { readRows } from "./sheet";
import { runImport } from "./importer";
import { demoFiles } from "./demo-files";
import { appUrl } from "./url";
import { createAuthToken, resetMfa } from "./inhouse-auth";

type Session = Awaited<ReturnType<typeof requireSession>>;
export type Result = {
  message?: string;
  redirect?: string;
  secret?: string;
  /** Records just made, for a form that goes on to attach files to them. */
  created?: { purchase: string; payment: string };
} | void;
type Handler = (f: FormData, s: Session) => Promise<Result>;

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim() || null;
const req = (f: FormData, k: string, label = k) => {
  const v = str(f, k);
  if (!v) throw new Error(`Enter ${label.replace(/_/g, " ")}.`);
  return v;
};
const bool = (f: FormData, k: string) =>
  f.get(k) === "on" || f.get(k) === "true";
const amount = (f: FormData, k: string) => {
  const v = str(f, k);
  return v ? toPaise(v) : 0;
};
const number = (f: FormData, k: string) => {
  const v = str(f, k);
  if (v === null) return null;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error("Enter a valid number.");
  return n;
};
const db = <T>(s: Session, fn: (q: Q) => Promise<T>) => withUser(s.uid, fn);
const call = (s: Session, fn: string, payload: object) =>
  db(
    s,
    async (q) =>
      (await q(`select ims.${fn}($1) as r`, [JSON.stringify(payload)]))[0].r,
  );
const must = (s: Session, perm: string) => {
  if (!s.can(perm))
    throw new Error("You do not have permission for this action.");
};

/** Insert or update a row through row level security. Column names come from code, never from the request. */
async function save(
  q: Q,
  table: string,
  id: string | null,
  data: Record<string, unknown>,
): Promise<string> {
  const cols = Object.keys(data),
    vals = Object.values(data);
  if (id) {
    const rows = await q(
      `update ims.${table} set ${cols.map((c, i) => `${c}=$${i + 2}`).join(",")} where id=$1 returning id`,
      [id, ...vals],
    );
    if (!rows.length)
      throw new Error("You do not have permission to change this record.");
    return id;
  }
  return (
    await q(
      `insert into ims.${table}(${cols}) values (${cols.map((_, i) => `$${i + 1}`)}) returning id`,
      vals,
    )
  )[0].id;
}

const password = () => randomBytes(9).toString("base64url");

async function loginTarget(s: Session, memberId: string) {
  must(s, "members.manage");
  const [m] = await db(s, (q) =>
    q(
      "select m.auth_user_id, m.full_name, p.email, ims.is_elevated(m.id) as elevated from ims.members m left join ims.member_private p on p.member_id=m.id where m.id=$1",
      [memberId],
    ),
  );
  if (!m) throw new Error("Member not found.");
  if (m.elevated) must(s, "roles.manage");
  return m as {
    auth_user_id: string | null;
    full_name: string;
    email: string | null;
    elevated: boolean;
  };
}

async function createLogin(s: Session, memberId: string, email: string) {
  const admin = adminClient(),
    pw = password();
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: pw,
    email_confirm: true,
  });
  if (error || !data.user)
    throw new Error(error?.message ?? "Could not create the login.");
  try {
    await db(s, (q) =>
      q("select ims.link_login($1,$2)", [memberId, data.user.id]),
    );
  } catch (e) {
    await admin.auth.admin.deleteUser(data.user.id);
    throw e;
  }
  return pw;
}

/** Creates the login silently (no email sent) so the member can sign in with Google OAuth or an in-house setup link. */
async function ensureAuthUser(s: Session, memberId: string, email: string): Promise<string> {
  const admin = adminClient();
  const pw = password();
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: pw,
    email_confirm: true,
  });
  if (error || !data.user)
    throw new Error(error?.message ?? "Could not create the login.");
  try {
    await db(s, (q) => q("select ims.link_login($1,$2)", [memberId, data.user.id]));
  } catch (e) {
    await admin.auth.admin.deleteUser(data.user.id);
    throw e;
  }
  return data.user.id;
}

const txnPayload = (f: FormData, s: Session) => {
  const type = req(f, "type");
  const own = type === "advance" || type === "fund_deposit";
  return {
    type,
    amount_paise: toPaise(req(f, "amount")),
    occurred_at: dateToTs(str(f, "occurred_at") ?? ""),
    sender_id: str(f, "sender_id") ?? (own ? s.me.id : null),
    receiver_id: str(f, "receiver_id"),
    purchase_id: str(f, "purchase_id"),
    claim_id: str(f, "claim_id"),
    fund_id: str(f, "fund_id"),
    source: str(f, "source"),
    direction: str(f, "direction"),
    method: str(f, "method"),
    reference_no: str(f, "reference_no"),
    description: str(f, "description"),
    verified: f.has("verified_shown") ? bool(f, "verified") : undefined,
    is_historical: bool(f, "is_historical"),
    idempotency_key: str(f, "_key"),
  };
};

export const handlers: Record<string, Handler> = {
  /* ---------- ledger ---------- */
  async recordTxn(f, s) {
    const id = await call(s, "post_txn", txnPayload(f, s));
    return { redirect: `/ledger/${id}` };
  },
  async splitPurchase(f, s) {
    const shares = [...f.keys()]
      .filter((k) => k.startsWith("amt_") && str(f, k))
      .map((k) => {
        const holder = k.slice(4);
        return {
          [holder.startsWith("fund:") ? "fund_id" : "member_id"]: holder.replace(/^fund:/, ""),
          paise: amount(f, k),
        };
      });
    const n = await call(s, "split_purchase", {
      purchase_id: req(f, "purchase_id"),
      buyer_id: req(f, "buyer_id", "who placed the order"),
      shares,
      occurred_at: dateToTs(str(f, "occurred_at") ?? ""),
      method: str(f, "method"),
      verified: bool(f, "verified"),
      idempotency_key: str(f, "_key"),
    });
    return { message: `${n} entr${n > 1 ? "ies" : "y"} recorded. Attach proofs from each one below.` };
  },
  async setParticipants(f, s) {
    const ids = f.getAll("participant").map(String).filter(Boolean);
    await db(s, (q) =>
      q("select ims.set_participants($1,$2::uuid[])", [req(f, "purchase_id"), ids]),
    );
    return { message: ids.length ? `Bill shared by ${ids.length}` : "Split cleared" };
  },
  async addContributor(f, s) {
    const po = req(f, "purchase_id");
    const who = req(f, "member_id");
    const current = await db(s, (q) =>
      q<{ member_id: string }>("select member_id from ims.bill_participants($1)", [po]),
    );
    const ids = new Set(current.map((r) => r.member_id));
    if (ids.has(who)) throw new Error("That person is already sharing this bill.");
    ids.add(who);
    await db(s, (q) =>
      q("select ims.set_participants($1,$2::uuid[])", [po, [...ids]]),
    );
    if (!bool(f, "rebalance") || !s.can("finance.manage"))
      return { message: "Added. Everyone's share is now recalculated." };
    const rows = await db(s, (q) =>
      q<any>("select * from ims.bill_contributions() where purchase_id=$1 and member_id is not null", [po]),
    );
    const over = rows
      .map((r) => ({ id: r.member_id, d: Number(r.contributed) - Number(r.share ?? 0) }))
      .filter((r) => r.d > 0);
    const under = rows
      .map((r) => ({ id: r.member_id, d: Number(r.share ?? 0) - Number(r.contributed) }))
      .filter((r) => r.d > 0);
    const items: any[] = [];
    for (const u of under)
      for (const o of over) {
        const amt = Math.min(u.d, o.d);
        if (amt <= 0) continue;
        u.d -= amt;
        o.d -= amt;
        items.push({
          type: "member_transfer",
          sender_id: u.id,
          receiver_id: o.id,
          purchase_id: po,
          amount_paise: amt,
          verified: true,
          method: "Cash/UPI",
          description: "Bill split rebalanced after a new contributor joined",
          idempotency_key: str(f, "_key") ? `${str(f, "_key")}:${items.length}` : undefined,
        });
      }
    if (!items.length)
      return { message: "Added. Nobody had paid more than their new share, so no money needs to move." };
    await call(s, "post_many", items);
    return {
      message: `Added. ${items.length} transfer${items.length > 1 ? "s" : ""} recorded so everyone's payment matches the new equal share.`,
    };
  },
  async verifyTxn(f, s) {
    await db(s, (q) => q("select ims.verify_txn($1)", [req(f, "id")]));
    return { message: "Verified" };
  },
  async rejectTxn(f, s) {
    await db(s, (q) =>
      q("select ims.reject_txn($1,$2)", [req(f, "id"), req(f, "reason")]),
    );
  },
  async reverseTxn(f, s) {
    await db(s, (q) =>
      q("select ims.reverse_txn($1,$2)", [req(f, "id"), req(f, "reason")]),
    );
  },

  /* ---------- purchases ---------- */
  async savePurchase(f, s) {
    const paymentType = str(f, "payment_method") ?? "online";
    const cgstPercent = Number(str(f, "cgst_percent") ?? 0);
    const sgstPercent = Number(str(f, "sgst_percent") ?? 0);
    if (
      ![cgstPercent, sgstPercent].every(
        (v) => Number.isFinite(v) && v >= 0 && v <= 100,
      )
    )
      throw new Error("CGST and SGST must each be between 0 and 100%.");
    const invoice = f.get("invoice_pdf");
    const invoiceFile =
      invoice instanceof File && invoice.size > 0 ? invoice : null;
    if (invoiceFile) {
      if (
        invoiceFile.type !== "application/pdf" ||
        invoiceFile.size > 3 * 1024 * 1024
      )
        throw new Error("Choose a PDF invoice no larger than 3 MB.");
    }
    // checked before anything is saved, so a bad file cannot leave a purchase behind
    const bytes = invoiceFile && Buffer.from(await invoiceFile.arrayBuffer());
    if (bytes && bytes.subarray(0, 5).toString("ascii") !== "%PDF-")
      throw new Error("The selected file is not a valid PDF.");
    const items = (JSON.parse(req(f, "items")) as any[])
      .filter((i) => i.name?.trim())
      .map((i) => {
        if (!(Number(i.qty) > 0))
          throw new Error(`Enter a quantity for ${i.name}.`);
        return {
          id: i.id || null,
          name: i.name.trim(),
          url: i.url || null,
          qty: Number(i.qty),
          unit_price_paise: toPaise(i.price || "0"),
          component_id: i.component_id || null,
          bom_entry_id: i.bom_entry_id || null,
        };
      });
    const subtotalPaise = items.reduce(
      (total, item) => total + Math.round(item.qty * item.unit_price_paise),
      0,
    );
    const gstPaise = Math.round(
      (subtotalPaise * (cgstPercent + sgstPercent)) / 100,
    );
    const id = await call(s, "save_purchase", {
      id: str(f, "id"),
      items,
      idempotency_key: str(f, "_key"),
      ...Object.fromEntries(
        [
          "purchase_date",
          "supplier_id",
          "supplier_order_id",
          "invoice_no",
          "project_id",
          "ordered_by",
          "payment_method",
          "expected_date",
          "notes",
        ].map((k) => [k, str(f, k)]),
      ),
      mode: paymentType,
      payment_method: paymentType,
      gst_paise: gstPaise,
      shipping_paise: amount(f, "shipping"),
      discount_paise: amount(f, "discount"),
      invoice_not_required: bool(f, "invoice_not_required"),
      is_historical: bool(f, "is_historical"),
    });
    if (f.get("participants_shown")) {
      const ids = f.getAll("participant").map(String).filter(Boolean);
      await db(s, (q) =>
        q("select ims.set_participants($1,$2::uuid[])", [id, ids]),
      );
    }
    if (invoiceFile) {
      const bytes = Buffer.from(await invoiceFile.arrayBuffer());
      if (bytes.subarray(0, 5).toString("ascii") !== "%PDF-")
        throw new Error("The selected file is not a valid PDF.");
      const path = `${s.uid}/${randomUUID()}.pdf`;
      const storage = adminClient().storage.from(BUCKET);
      const uploaded = await storage.upload(path, bytes, {
        contentType: "application/pdf",
        upsert: false,
      });
      if (uploaded.error)
        throw new Error(
          `Could not upload the invoice: ${uploaded.error.message}`,
        );
      try {
        const [{ r }] = await db(s, (q) =>
          q("select ims.add_document($1) as r", [
            JSON.stringify({
              entity: "purchase",
              entity_id: id,
              category: "invoice",
              path,
              file_name:
                invoiceFile.name
                  .replace(/[^\p{L}\p{N} ._()-]/gu, "_")
                  .slice(-120) || "invoice.pdf",
              mime: "application/pdf",
              size_bytes: bytes.length,
              sha256: createHash("sha256").update(bytes).digest("hex"),
            }),
          ]),
        );
        if (!r.created && r.path !== path) await storage.remove([path]);
      } catch (error) {
        await storage.remove([path]);
        throw error;
      }
    }
    return { redirect: `/purchases/${id}` };
  },
  async purchaseStatus(f, s) {
    await db(s, (q) =>
      q("select ims.set_purchase_status($1,$2)", [
        req(f, "id"),
        req(f, "status"),
      ]),
    );
  },
  async receiveItems(f, s) {
    const lines = [...f.keys()]
      .filter((k) => k.startsWith("recv_"))
      .map((k) => {
        const item = k.slice(5);
        return {
          item_id: item,
          qty: number(f, k) ?? 0,
          stock: s.can("inventory.manage") && bool(f, "stock"),
          allocate: bool(f, "allocate"),
          component_id: str(f, `comp_${item}`),
        };
      });
    await db(s, (q) =>
      q("select ims.receive_items($1,$2,$3)", [
        req(f, "purchase_id"),
        JSON.stringify(lines),
        req(f, "date"),
      ]),
    );
    return { message: "Delivery recorded" };
  },
  async stockItem(f, s) {
    await db(s, (q) =>
      q("select ims.stock_item($1,null,$2)", [
        req(f, "item_id"),
        str(f, "component_id"),
      ]),
    );
  },

  /* ---------- reimbursements ---------- */
  /** "I bought this, please pay me back": the purchase and the payment are saved together, or not at all. */
  async requestReimbursement(f, s) {
    const paise = toPaise(req(f, "amount", "the amount you paid"));
    const date = req(f, "date", "the date you paid");
    const key = req(f, "_key");
    const finance = s.can("finance.manage");
    const payer = (finance && str(f, "member_id")) || s.me.id;
    const common = { payment_method: str(f, "method"), project_id: str(f, "project_id") };
    const created = await db(s, async (q) => {
      const [{ id: purchase }] = await q("select ims.save_purchase($1) as id", [
        JSON.stringify({
          ...common,
          items: [{ name: req(f, "item", "what you bought"), qty: 1, unit_price_paise: paise }],
          purchase_date: date,
          supplier_id: str(f, "supplier_id"),
          invoice_no: str(f, "invoice_no"),
          invoice_not_required: bool(f, "no_bill"),
          notes: str(f, "notes"),
          requested_by: payer, // the database ignores this unless the sender is an administrator
          idempotency_key: key,
        }),
      ]);
      // save_purchase holds the ledger lock until commit, so two requests cannot both pass this
      const reference = str(f, "reference_no");
      if (reference && (await q("select ims.payment_already_used($1,$2,$3) as used", [reference, paise, `${key}:pay`]))[0].used)
        throw new Error("This payment reference has already been submitted with the same amount.");
      const [{ id: payment }] = await q("select ims.post_txn($1) as id", [
        JSON.stringify({
          type: "advance",
          sender_id: payer,
          purchase_id: purchase,
          amount_paise: paise,
          occurred_at: dateToTs(date),
          method: common.payment_method,
          reference_no: reference,
          verified: finance && bool(f, "verified"),
          idempotency_key: `${key}:pay`,
        }),
      ]);
      const [{ status }] = await q("select status from ims.purchases where id=$1", [purchase]);
      if (status === "requested") await q("select ims.set_purchase_status($1,'awaiting_approval')", [purchase]);
      return { purchase, payment };
    });
    return { message: "Request submitted", created };
  },
  async saveClaim(f, s) {
    const purchases = f.getAll("po").map((id) => ({
      purchase_id: String(id),
      claimed_paise: amount(f, `claimed_${id}`) || null,
    }));
    if (purchases.length === 0)
      throw new Error("Select at least one purchase to include in the claim.");
    const id = await call(s, "save_claim", {
      purchases,
      remarks: str(f, "remarks"),
    });
    return { redirect: `/reimbursements/${id}` };
  },
  async claimStage(f, s) {
    await call(s, "set_claim_stage", {
      id: req(f, "id"),
      stage: req(f, "stage"),
      approved_paise: amount(f, "approved") || null,
      date: str(f, "date"),
      college_ref: str(f, "college_ref"),
      remarks: str(f, "remarks"),
    });
  },
  async distribute(f, s) {
    const lines = Array.from({ length: Number(req(f, "count")) }, (_, i) => ({
      purchase_id: str(f, `po_${i}`),
      member_id: str(f, `member_${i}`),
      fund_id: str(f, `fund_${i}`),
      amount_paise: amount(f, `amt_${i}`),
    }));
    const n = await call(s, "confirm_distribution", {
      claim_id: req(f, "claim_id"),
      lines,
      occurred_at: dateToTs(str(f, "occurred_at") ?? ""),
      method: str(f, "method"),
      reference_no: str(f, "reference_no"),
      idempotency_key: str(f, "_key"),
    });
    return { message: `${n} repayment record${n > 1 ? "s" : ""} posted` };
  },

  /* ---------- members ---------- */
  async saveMember(f, s) {
    const existing = str(f, "id");
    const initialAccess = str(f, "initial_access") ?? "member";
    if (!existing && initialAccess === "administrator") must(s, "roles.manage");
    if (!existing && !["member", "administrator"].includes(initialAccess))
      throw new Error("Choose Member or Administrator access.");
    const id = await db(s, async (q) => {
      const id = await save(q, "members", existing, {
        full_name: req(f, "full_name"),
        department_id: str(f, "department_id"),
        year_of_study: number(f, "year_of_study"),
        club_title: str(f, "club_title"),
        batch: str(f, "batch"),
        joined_on: str(f, "joined_on"),
        status: str(f, "status") ?? "active",
      });
      await q(
        `insert into ims.member_private(member_id,email,phone,roll_no) values ($1,$2,$3,$4)
               on conflict (member_id) do update set email=excluded.email, phone=excluded.phone, roll_no=excluded.roll_no`,
        [
          id,
          str(f, "email")?.toLowerCase() ?? null,
          str(f, "phone"),
          str(f, "roll_no"),
        ],
      );
      if (!existing && initialAccess === "administrator") {
        const [adminRole] = await q(
          "select id from ims.roles where name='Administrator'",
        );
        if (!adminRole)
          throw new Error("Administrator role is missing from this database.");
        await q(
          "insert into ims.member_roles(member_id,role_id) values ($1,$2) on conflict do nothing",
          [id, adminRole.id],
        );
      }
      return id;
    });
    if (existing) return undefined;
    const email = str(f, "email")?.toLowerCase();
    if (!email) return { redirect: `/members/${id}` };
    try {
      await ensureAuthUser(s, id, email);
      return { redirect: `/members/${id}?notice=created_login` };
    } catch (e: any) {
      // the member is saved either way; the person adding them can retry from the profile
      return { redirect: `/members/${id}?notice=invite_failed&why=${encodeURIComponent(String(e?.message ?? "").slice(0, 200))}` };
    }
  },
  async memberRoles(f, s) {
    const id = req(f, "member_id");
    await db(s, async (q) => {
      must(s, "roles.manage");
      await q("delete from ims.member_roles where member_id=$1", [id]);
      for (const r of f.getAll("role"))
        await q("insert into ims.member_roles values ($1,$2)", [id, r]);
    });
  },
  async memberTeams(f, s) {
    const id = req(f, "member_id");
    await db(s, async (q) => {
      must(s, "members.manage");
      await q("delete from ims.member_teams where member_id=$1", [id]);
      for (const t of f.getAll("team"))
        await q("insert into ims.member_teams values ($1,$2)", [id, t]);
    });
  },
  async createLogin(f, s) {
    const id = req(f, "member_id");
    const m = await loginTarget(s, id);
    if (!m.email) throw new Error("Add an email address to this member first.");
    if (m.auth_user_id) {
      const pw = password();
      const { error } = await adminClient().auth.admin.updateUserById(
        m.auth_user_id,
        { password: pw },
      );
      if (error) throw new Error(error.message);
      return { secret: `${m.email}\nNew temporary password: ${pw}` };
    }
    return {
      secret: `${m.email}\nTemporary password: ${await createLogin(s, id, m.email)}`,
    };
  },
  async bulkLogins(_f, s) {
    must(s, "members.manage");
    const rows = await db(s, (q) =>
      q(
        `select m.id, p.email from ims.members m join ims.member_private p on p.member_id=m.id
       where m.auth_user_id is null and m.status='active' and p.email is not null and (not ims.is_elevated(m.id) or ims.has_perm('roles.manage')) order by length(m.code), m.code limit 100`,
      ),
    );
    if (!rows.length)
      return { message: "Every member with an email already has a login." };
    const lines: string[] = [];
    for (const r of rows) {
      try {
        lines.push(`${r.email},${await createLogin(s, r.id, r.email)}`);
      } catch (e: any) {
        lines.push(`${r.email},FAILED: ${e.message}`);
      }
    }
    return { secret: `email,temporary_password\n${lines.join("\n")}` };
  },
  async inviteMember(f, s) {
    const id = req(f, "member_id");
    const m = await loginTarget(s, id);
    if (!m.email) throw new Error("Add an email address to this member first.");
    if (!m.auth_user_id) await ensureAuthUser(s, id, m.email);
    const link = await createAuthToken(id, "setup", s.me.id, 24);
    return {
      message: "One-time setup link created (expires in 24 hours).",
      secret: `${m.email}\nOne-time setup link (valid 24 hours):\n${link}`,
    };
  },
  async resetByEmail(f, s) {
    const id = req(f, "member_id");
    const m = await loginTarget(s, id);
    if (!m.email) throw new Error("Add an email address to this member first.");
    if (!m.auth_user_id) await ensureAuthUser(s, id, m.email);
    const link = await createAuthToken(id, "reset", s.me.id, 24);
    return {
      message: "One-time password reset link created (expires in 24 hours).",
      secret: `${m.email}\nOne-time reset link (valid 24 hours):\n${link}`,
    };
  },
  async resetMemberMfa(f, s) {
    const id = req(f, "member_id");
    await loginTarget(s, id);
    await resetMfa(id);
    return { message: "Two-factor authentication reset for this member." };
  },
  async deleteMember(f, s) {
    must(s, "members.manage");
    const id = req(f, "member_id");
    const [r] = await db(s, (q) => q("select ims.delete_member($1) as u", [id]));
    if (r.u) {
      const { error } = await adminClient().auth.admin.deleteUser(r.u);
      if (error && !/not.?found/i.test(error.message))
        return { redirect: "/members?notice=login_left" };
    }
    return { redirect: "/members?notice=deleted" };
  },
  async changePassword(f) {
    const pw = req(f, "password");
    if (pw.length < 10) throw new Error("Use at least 10 characters.");
    if (pw !== str(f, "confirm"))
      throw new Error("The two passwords do not match.");
    const { error } = await (
      await userClient()
    ).auth.updateUser({ password: pw });
    if (error) throw new Error(error.message);
    if (f.has("home")) return { redirect: "/" };   // the set-password page sends people on to the app
    return { message: "Password changed" };
  },
  async logout(_f, s) {
    await db(s, (q) => q("select ims.log_auth_event($1)", ["sign_out"]));
    await (await userClient()).auth.signOut();
    return { redirect: "/login" };
  },

  /* ---------- projects, funds ---------- */
  async saveProject(f, s) {
    const id = await db(s, (q) =>
      save(q, "projects", str(f, "id"), {
        name: req(f, "name"),
        kind: str(f, "kind") === "event" ? "event" : "project",
        description: str(f, "description"),
        category: str(f, "category"),
        lead_id: str(f, "lead_id"),
        start_date: str(f, "start_date"),
        deadline: str(f, "deadline"),
        budget_paise: amount(f, "budget"),
        status: str(f, "status") ?? "active",
        notes: str(f, "notes"),
      }),
    );
    return str(f, "id") ? undefined : { redirect: `/projects/${id}` };
  },
  async projectMembers(f, s) {
    const id = req(f, "project_id");
    await db(s, async (q) => {
      must(s, "projects.manage");
      await q("delete from ims.project_members where project_id=$1", [id]);
      for (const m of f.getAll("member"))
        await q("insert into ims.project_members values ($1,$2)", [id, m]);
    });
  },
  async saveFund(f, s) {
    await db(s, (q) =>
      save(q, "funds", str(f, "id"), {
        name: req(f, "name"),
        contribution_paise: amount(f, "contribution"),
        department_id: str(f, "department_id"),
        project_id: str(f, "project_id"),
        is_active: str(f, "id") ? bool(f, "is_active") : true,
      }),
    );
  },
  async fundTarget(f, s) {
    must(s, "finance.manage");
    const args = [req(f, "fund_id"), req(f, "member_id")];
    await db(s, (q) =>
      str(f, "target") === null
        ? q(
            "delete from ims.fund_targets where fund_id=$1 and member_id=$2",
            args,
          )
        : q(
            "insert into ims.fund_targets values ($1,$2,$3) on conflict (fund_id,member_id) do update set target_paise=excluded.target_paise",
            [...args, amount(f, "target")],
          ),
    );
  },

  /* ---------- inventory and BOM ---------- */
  async saveComponent(f, s) {
    const id = await db(s, async (q) => {
      const existing = str(f, "id");
      const data: Record<string, unknown> = {
        name: req(f, "name"),
        category: str(f, "category") ?? "Miscellaneous",
        specs: str(f, "specs"),
        unit: str(f, "unit") ?? "pcs",
        unit_cost_paise: amount(f, "unit_cost"),
        supplier_id: str(f, "supplier_id"),
        min_stock: number(f, "min_stock") ?? 0,
        is_tool: bool(f, "is_tool"),
        notes: str(f, "notes"),
      };
      if (!existing) data.location = str(f, "location");
      const id = await save(q, "components", existing, data);
      const opening = number(f, "opening_qty");
      if (!existing && opening)
        await q("select ims.move_stock($1)", [
          JSON.stringify({
            component_id: id,
            type: "stock_in",
            qty: opening,
            note: "Opening balance",
          }),
        ]);
      return id;
    });
    return str(f, "id") ? undefined : { redirect: `/inventory/${id}` };
  },
  async moveStock(f, s) {
    await call(s, "move_stock", {
      component_id: req(f, "component_id"),
      type: req(f, "type"),
      qty: number(f, "qty"),
      project_id: str(f, "project_id"),
      for_member_id: str(f, "for_member_id"),
      location: str(f, "location"),
      note: str(f, "note"),
    });
    return { message: "Stock updated" };
  },
  async addBom(f, s) {
    await call(s, "add_bom_entry", {
      project_id: req(f, "project_id"),
      component_id: str(f, "component_id"),
      name: str(f, "name"),
      category: str(f, "category"),
      specs: str(f, "specs"),
      description: str(f, "description"),
      subsystem: str(f, "subsystem"),
      required_qty: number(f, "required_qty"),
      est_unit_cost_paise: amount(f, "est_unit_cost"),
      supplier_id: str(f, "supplier_id"),
      url: str(f, "url"),
      priority: number(f, "priority"),
      responsible_id: str(f, "responsible_id"),
      notes: str(f, "notes"),
    });
  },
  async updateBom(f, s) {
    await db(s, (q) =>
      save(q, "bom_entries", req(f, "id"), {
        subsystem: str(f, "subsystem") ?? "Miscellaneous",
        required_qty: number(f, "required_qty"),
        est_unit_cost_paise: amount(f, "est_unit_cost"),
        supplier_id: str(f, "supplier_id"),
        url: str(f, "url"),
        priority: number(f, "priority") ?? 2,
        responsible_id: str(f, "responsible_id"),
        notes: str(f, "notes"),
      }),
    );
  },
  async deleteBom(f, s) {
    const rows = await db(s, (q) =>
      q("delete from ims.bom_entries where id=$1 returning id", [req(f, "id")]),
    );
    if (!rows.length)
      throw new Error("You do not have permission to remove this line.");
  },
  async bomToPurchase(f, s) {
    const ids = f.getAll("bom").map(String);
    if (!ids.length)
      throw new Error("Select at least one line with a shortage.");
    const lines = await db(s, (q) =>
      q(
        "select id, component_id, component_name, shortage_qty, est_unit_cost_paise, url from ims.bom_status where id = any($1) and project_id=$2 and shortage_qty > 0",
        [ids, req(f, "project_id")],
      ),
    );
    if (!lines.length) throw new Error("The selected lines have no shortage.");
    const id = await call(s, "save_purchase", {
      idempotency_key: str(f, "_key"),
      project_id: req(f, "project_id"),
      supplier_id: str(f, "supplier_id"),
      notes: "Created from BOM shortages",
      items: lines.map((l) => ({
        name: l.component_name,
        component_id: l.component_id,
        bom_entry_id: l.id,
        url: l.url,
        qty: l.shortage_qty,
        unit_price_paise: l.est_unit_cost_paise,
      })),
    });
    return { redirect: `/purchases/${id}` };
  },

  /* ---------- documents ---------- */
  async removeAttachment(f, s) {
    const [row] = await db(s, (q) =>
      q("select ims.remove_document_link($1) as path", [req(f, "link_id")]),
    );
    if (row.path) await adminClient().storage.from(BUCKET).remove([row.path]);
  },

  /* ---------- settings ---------- */
  async saveSettings(f, s) {
    const logo = f.get("logo") as File | null;
    let logoData: string | undefined;
    if (logo?.size) {
      if (
        !["image/png", "image/jpeg", "image/webp"].includes(logo.type) ||
        logo.size > 100_000
      )
        throw new Error("Use a PNG, JPG or WEBP logo under 100 KB.");
      logoData = `data:${logo.type};base64,${Buffer.from(await logo.arrayBuffer()).toString("base64")}`;
    }
    const data: Record<string, unknown> = {
      org_name: req(f, "org_name"),
      logo_text: req(f, "logo_text").slice(0, 3),
      po_prefix: req(f, "po_prefix"),
      max_file_mb: number(f, "max_file_mb"),
      proofs_visible_to_all: bool(f, "proofs_visible_to_all"),
      member_totals_visible: bool(f, "member_totals_visible"),
      require_mfa: bool(f, "require_mfa"),
      fy_start_month: number(f, "fy_start_month"),
      ay_start_month: number(f, "ay_start_month"),
    };
    if (logoData !== undefined) data.logo_data = logoData;
    if (bool(f, "remove_logo")) data.logo_data = null;
    await db(s, async (q) => {
      const cols = Object.keys(data);
      const rows = await q(
        `update ims.settings set ${cols.map((c, i) => `${c}=$${i + 1}`)} where true returning id`,
        Object.values(data),
      );
      if (!rows.length)
        throw new Error("You do not have permission to change settings.");
    });
  },
  async saveClubBudget(f, s) {
    must(s, "settings.manage");
    const paise = amount(f, "club_budget");
    await db(s, async (q) => {
      const rows = await q(
        "update ims.settings set club_budget_paise=$1 where true returning id",
        [paise ?? 0],
      );
      if (!rows.length)
        throw new Error("You do not have permission to change the club budget.");
    });
  },
  async saveLookup(f, s) {
    await db(s, (q) =>
      save(q, "lookups", null, {
        kind: req(f, "kind"),
        name: req(f, "name"),
        parent_id: str(f, "parent_id"),
      }),
    );
  },
  async deleteLookup(f, s) {
    must(s, "settings.manage");
    await db(s, (q) =>
      q("delete from ims.lookups where id=$1", [req(f, "id")]),
    );
  },
  async saveSupplier(f, s) {
    must(s, "purchases.manage");
    await db(s, (q) =>
      save(q, "suppliers", str(f, "id"), {
        name: req(f, "name"),
        website: str(f, "website"),
        phone: str(f, "phone"),
        notes: str(f, "notes"),
      }),
    );
  },
  async deleteSupplier(f, s) {
    must(s, "purchases.manage");
    await db(s, async (q) => {
      const id = req(f, "id");
      const [refs] = await q(
        `select
           (select count(*) from ims.purchases where supplier_id=$1) as purchases,
           (select count(*) from ims.components where supplier_id=$1) as components,
           (select count(*) from ims.bom_entries where supplier_id=$1) as bom_entries`,
        [id],
      );
      if (
        Number(refs.purchases) +
          Number(refs.components) +
          Number(refs.bom_entries) >
        0
      ) {
        throw new Error(
          "This supplier is used by purchases, inventory, or a BOM and cannot be deleted.",
        );
      }
      const rows = await q(
        "delete from ims.suppliers where id=$1 returning id",
        [id],
      );
      if (!rows.length)
        throw new Error(
          "Supplier not found or you do not have permission to delete it.",
        );
    });
  },
  async saveRole(f, s) {
    must(s, "roles.manage");
    const id = str(f, "id"),
      permissions = f.getAll("perm").map(String);
    await db(s, async (q) => {
      if (id) {
        const [r] = await q("select name from ims.roles where id=$1", [id]);
        if (r?.name === "Administrator")
          throw new Error("The Administrator role always has full access.");
      }
      const roleId = await save(q, "roles", id, {
        name: req(f, "name"),
        permissions,
      });
      if (permissions.includes("purchases.approve")) {
        await q(
          "insert into ims.approval_rules values ($1,$2) on conflict (role_id) do update set max_paise=excluded.max_paise",
          [roleId, amount(f, "max") || null],
        );
      } else
        await q("delete from ims.approval_rules where role_id=$1", [roleId]);
    });
  },
  async loadDemo(_f, s) {
    must(s, "settings.manage");
    await db(s, (q) => q("select ims.load_demo_data()"));
    const note = await demoFiles(s.uid).then(
      () => "with sample attachments",
      () => "but sample files could not be uploaded (check storage)",
    );
    return { message: `Demo data loaded, ${note}.` };
  },
  async purgeDemo(f, s) {
    must(s, "settings.manage");
    const [r] = await db(s, (q) =>
      q("select ims.purge_demo_data($1) as r", [req(f, "confirm")]),
    );
    const admin = adminClient();
    const left: string[] = [];
    if (
      r.r.paths.length &&
      (await admin.storage.from(BUCKET).remove(r.r.paths)).error
    )
      left.push(
        "Some demo files are still in storage (Supabase dashboard → Storage).",
      );
    let logins = 0;
    for (const user of r.r.users)
      if ((await admin.auth.admin.deleteUser(user)).error) logins++;
    if (logins)
      left.push(
        `${logins} demo login(s) could not be deleted (Supabase dashboard → Authentication).`,
      );
    return {
      message: "Demonstration data removed",
      secret: left.length ? left.join("\n") : undefined,
    };
  },
  async importData(f, s) {
    const kind = req(f, "kind");
    must(
      s,
      (
        {
          members: "members.manage",
          components: "inventory.manage",
          purchases: "finance.manage",
          deposits: "finance.manage",
          opening_balances: "finance.manage",
          bom: "bom.edit",
        } as any
      )[kind] ?? "settings.manage",
    );
    const file = f.get("file") as File | null;
    if (!file?.size) throw new Error("Choose a CSV or XLSX file.");
    if (file.size > 3_500_000)
      throw new Error("Split files larger than 3.5 MB into parts.");
    const rows = await readRows(file);
    if (!rows.length) throw new Error("The file has no data rows.");
    if (rows.length > 2000)
      throw new Error("Import at most 2,000 rows at a time.");
    const r = await db(s, (q) => runImport(q, kind, rows));
    const summary = `Imported ${r.added}, skipped ${r.skipped} already present, ${r.errors.length} with problems.`;
    return r.errors.length
      ? {
          message: summary,
          secret: `${summary}\n\n${r.errors.slice(0, 100).join("\n")}`,
        }
      : { message: summary };
  },
};
