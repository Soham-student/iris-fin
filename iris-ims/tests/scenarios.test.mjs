// Runs the real migrations on a throwaway PostgreSQL database and exercises them the way the app does:
// every call runs as role "authenticated" with a user's id, so permissions are tested too.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import pg from "pg";

const ADMIN = process.env.PGADMIN || "postgres://postgres:postgres@localhost:5432";
let pool, fund, supplier;
const M = {}; // name -> { id, uid }

const sys = async (sql, params) => (await pool.query(sql, params)).rows;
async function as(who, sql, params) {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query("select set_config('role','authenticated',true), set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: M[who].uid })]);
    const r = await c.query(sql, params);
    await c.query("commit");
    return r.rows;
  } catch (e) { await c.query("rollback"); throw e; } finally { c.release(); }
}
const post = (who, t) => as(who, "select ims.post_txn($1) id", [JSON.stringify(t)]).then((r) => r[0].id);
const totals = async (name) => (await sys("select * from ims.member_totals($1)", [M[name].id]))[0];
const spent = async (po) => Number((await sys("select paid_paise from ims.purchase_money where purchase_id=$1", [po]))[0].paid_paise);
const expenditure = async () => Number((await sys("select coalesce(sum(amount_paise),0) s from ims.postings where active and kind='spend'"))[0].s);

async function newPurchase(rupees, extra = {}, who = "admin") {
  const id = (await as(who, "select ims.save_purchase($1) id", [JSON.stringify({ supplier_id: supplier, items: [{ name: "Part", qty: 1, unit_price_paise: rupees * 100 }], ...extra })]))[0].id;
  if (who === "admin") await as("admin", "select ims.set_purchase_status($1,'approved')", [id]);
  return id;
}
const advance = (name, po, rupees, extra = {}) =>
  post("admin", { type: "advance", sender_id: M[name].id, purchase_id: po, amount_paise: rupees * 100, verified: true, ...extra });
async function claim(pos) {
  const id = (await as("treasurer", "select ims.save_claim($1) id", [JSON.stringify({ purchases: pos.map((p) => ({ purchase_id: p })) })]))[0].id;
  for (const stage of ["submitted", "approved"]) await as("treasurer", "select ims.set_claim_stage($1)", [JSON.stringify({ id, stage })]);
  return id;
}
const receive = (c, rupees) => post("treasurer", { type: "college_receipt", claim_id: c, receiver_id: M.treasurer.id, amount_paise: rupees * 100 });
const suggest = (c) => as("treasurer", "select * from ims.suggest_distribution($1)", [c]);
const confirm = (c, rows) => as("treasurer", "select ims.confirm_distribution($1)", [JSON.stringify({ claim_id: c, lines: rows.map((r) => ({ purchase_id: r.purchase_id, member_id: r.member_id, fund_id: r.fund_id, amount_paise: r.suggested })) })]);

before(async () => {
  execFileSync("bash", ["tests/reset-db.sh", "ims_test"], { stdio: "pipe" });
  pool = new pg.Pool({ connectionString: `${ADMIN}/ims_test`, max: 10 });
  const uid = async (n) => (await sys("insert into auth.users(email) values ($1) returning id", [`${n}@test.local`]))[0].id;
  const adminUid = await uid("admin");
  await sys("select ims.bootstrap_admin('admin@test.local','Admin')");
  M.admin = { uid: adminUid, id: (await sys("select id from ims.members where auth_user_id=$1", [adminUid]))[0].id };
  for (const n of ["treasurer", "procurement", "inventory", "a", "b", "c", "d", "e", "f"]) {
    const u = await uid(n);
    M[n] = { uid: u, id: (await sys("insert into ims.members(full_name, auth_user_id) values ($1,$2) returning id", [n, u]))[0].id };
  }
  for (const [n, role] of [["treasurer", "Treasurer"], ["procurement", "Procurement Manager"], ["inventory", "Inventory Manager"]])
    await sys("insert into ims.member_roles select $1, id from ims.roles where name=$2", [M[n].id, role]);
  // plain members are read-only; "b" is also allowed to request purchases
  await sys("insert into ims.roles(name, permissions) values ('Purchase Requester','{purchases.request,self.write}')");
  await sys("insert into ims.member_roles select $1, id from ims.roles where name='Purchase Requester'", [M.b.id]);
  fund = (await sys("select id from ims.funds limit 1"))[0].id;
  supplier = (await sys("insert into ims.suppliers(name) values ('Test Supplier') returning id"))[0].id;
});
after(() => pool.end());

test("five of ten members fund a purchase unequally", async () => {
  const po = await newPurchase(5000);
  for (const [n, amt] of [["a", 2000], ["b", 1500], ["c", 500], ["d", 500], ["e", 500]]) await advance(n, po, amt);
  assert.equal(await spent(po), 500000);
  assert.equal(Number((await totals("a")).contributed), 200000);
  assert.equal(Number((await totals("b")).outstanding), 150000);
  assert.equal(Number((await totals("f")).contributed), 0);
  assert.equal((await as("treasurer", "select * from ims.purchase_contributors($1)", [po])).length, 5);
  assert.deepEqual((await as("a", "select member_id from ims.purchase_contributors($1)", [po])).map((r) => r.member_id), [M.a.id], "a member sees only their own share");
  await assert.rejects(advance("f", po, 1), /exceed the purchase total/);
});

test("member-to-member transfer moves responsibility without adding expenditure", async () => {
  const po = await newPurchase(5000);
  const before = await expenditure();
  await advance("a", po, 5000);
  const [a0, b0] = [await totals("a"), await totals("b")];
  await post("admin", { type: "member_transfer", sender_id: M.b.id, receiver_id: M.a.id, purchase_id: po, amount_paise: 100000, verified: true });
  assert.equal((await expenditure()) - before, 500000);
  assert.equal(Number((await totals("a")).contributed), Number(a0.contributed) - 100000);
  assert.equal(Number((await totals("b")).contributed), Number(b0.contributed) + 100000);
  const rows = await as("admin", "select holder, outstanding from ims.purchase_contributors($1) order by holder", [po]);
  assert.deepEqual(rows.map((r) => [r.holder, Number(r.outstanding)]), [["a", 400000], ["b", 100000]]);
  await assert.rejects(post("admin", { type: "member_transfer", sender_id: M.c.id, receiver_id: M.b.id, purchase_id: po, amount_paise: 200000 }), /more than the outstanding/);
});

test("retries and repeated payment references are not counted twice", async () => {
  const po = await newPurchase(900);
  const t = { type: "advance", sender_id: M.c.id, purchase_id: po, amount_paise: 30000, idempotency_key: "k1", reference_no: "UPI123", verified: true };
  assert.equal(await post("admin", t), await post("admin", t));
  assert.equal(await spent(po), 30000);
  await assert.rejects(post("admin", { ...t, idempotency_key: "k2" }), /txn_reference_once/);
  await assert.rejects(as("admin", "select ims.save_purchase($1)", [JSON.stringify({ supplier_id: supplier, invoice_no: "X1", items: [{ name: "p", qty: 1, unit_price_paise: 1 }] })])
    .then(() => as("admin", "select ims.save_purchase($1)", [JSON.stringify({ supplier_id: supplier, invoice_no: "x1", items: [{ name: "p", qty: 1, unit_price_paise: 1 }] })])), /purchases_invoice_once/);
});

test("common fund part-funds a purchase and reimbursement replenishes it", async () => {
  await assert.rejects(post("treasurer", { type: "fund_purchase", fund_id: fund, purchase_id: await newPurchase(10), amount_paise: 1000 }), /does not have enough/);
  for (const n of ["a", "b", "c"]) await post("treasurer", { type: "fund_deposit", sender_id: M[n].id, fund_id: fund, amount_paise: 100000, verified: true });
  const po = await newPurchase(4000);
  await post("treasurer", { type: "fund_purchase", fund_id: fund, purchase_id: po, amount_paise: 250000 });
  await advance("d", po, 1500);
  const balance = async () => Number((await sys("select balance from ims.fund_totals() where fund_id=$1", [fund]))[0].balance);
  assert.equal(await balance(), 50000);
  const id = await claim([po]);
  await receive(id, 4000);
  assert.equal(await balance(), 50000, "receipt alone must not touch the fund");
  const s = await suggest(id);
  assert.equal(Number(s.find((r) => r.fund_id).suggested), 250000);
  assert.equal(Number(s.find((r) => r.member_id === M.d.id).suggested), 150000);
  await confirm(id, s);
  assert.equal(await balance(), 300000);
});

test("partial reimbursement: receipt never marks members repaid; repayment does", async () => {
  const po = await newPurchase(1000);
  await advance("e", po, 333); await advance("f", po, 667);
  const owedE = Number((await totals("e")).outstanding);
  const id = await claim([po]);
  await receive(id, 500);
  assert.equal(Number((await totals("e")).outstanding), owedE);
  assert.equal((await sys("select stage from ims.claims where id=$1", [id]))[0].stage, "partially_received");
  const s = await suggest(id);
  assert.equal(s.reduce((x, r) => x + Number(r.suggested), 0), 50000, "split is exact to the paisa");
  await assert.rejects(confirm(id, [{ ...s[0], suggested: 60000 }]), /college money still held|outstanding/);
  await confirm(id, s);
  assert.equal(Number((await totals("e")).outstanding), owedE - Number(s.find((r) => r.member_id === M.e.id).suggested));
  await assert.rejects(receive(id, 501), /more than the college still owes/);
  await receive(id, 500);
  assert.equal((await sys("select stage from ims.claims where id=$1", [id]))[0].stage, "fully_received");
});

test("repayment limits, unverified payments and reversals", async () => {
  const po = await newPurchase(800);
  const t = await advance("b", po, 800, { verified: false });
  const repay = (amt) => post("treasurer", { type: "repayment", source: "external", receiver_id: M.b.id, purchase_id: po, amount_paise: amt });
  await assert.rejects(repay(100), /verified outstanding/);
  await as("treasurer", "select ims.verify_txn($1)", [t]);
  await assert.rejects(repay(80001), /more than the outstanding/);
  const r = await repay(80000);
  await assert.rejects(as("treasurer", "select ims.reverse_txn($1,'entered twice')", [t]), /more than the outstanding/);
  await as("treasurer", "select ims.reverse_txn($1,'wrong member')", [r]);
  await as("treasurer", "select ims.reverse_txn($1,'wrong amount')", [t]);
  assert.equal(await spent(po), 0);
  assert.equal((await sys("select count(*) n from ims.transactions where purchase_id=$1", [po]))[0].n, "4", "originals are kept");
  await assert.rejects(as("treasurer", "delete from ims.transactions where id=$1", [t]), /permission denied/);
  await assert.rejects(as("treasurer", "update ims.transactions set amount_paise=1 where id=$1", [t]), /permission denied/);
});

test("multiple proofs, missing proof, and who can see them", async () => {
  const po = await newPurchase(600);
  const t1 = await advance("c", po, 300), t2 = await advance("d", po, 300);
  for (const n of [1, 2]) await as("c", "select ims.add_document($1)", [JSON.stringify({ entity: "transaction", entity_id: t1, sha256: "h" + n, path: "p" + n, file_name: `proof${n}.png`, mime: "image/png", size_bytes: 10, category: "payment_proof" })]);
  const count = async (who, t) => Number((await as(who, "select count(*) n from ims.document_links where transaction_id=$1", [t]))[0].n);
  assert.equal(await count("c", t1), 2);
  assert.equal(await count("treasurer", t1), 2);
  assert.equal(await count("d", t1), 0);
  assert.equal(await count("treasurer", t2), 0);
  await assert.rejects(as("d", "select ims.add_document($1)", [JSON.stringify({ entity: "transaction", entity_id: t1, sha256: "z", path: "z", file_name: "z.png", mime: "image/png", size_bytes: 10, category: "payment_proof" })]), /cannot attach/);
});

test("partial delivery, no double stocking, allocation across projects", async () => {
  const project = async (n) => (await as("admin", "insert into ims.projects(name) values ($1) returning id", [n]))[0].id;
  const [p1, p2] = [await project("One"), await project("Two")];
  const part = (await as("inventory", "insert into ims.components(name) values ('Motor') returning id"))[0].id;
  const b1 = (await as("admin", "select ims.add_bom_entry($1) id", [JSON.stringify({ project_id: p1, component_id: part, required_qty: 6, priority: 1 })]))[0].id;
  await as("admin", "select ims.add_bom_entry($1)", [JSON.stringify({ project_id: p2, component_id: part, required_qty: 5 })]);
  const po = await newPurchase(1, { items: [{ name: "Motor", qty: 10, unit_price_paise: 100, component_id: part, bom_entry_id: b1 }] });
  const item = (await sys("select id from ims.purchase_items where purchase_id=$1", [po]))[0].id;
  await as("inventory", "select ims.receive_items($1,$2)", [po, JSON.stringify([{ item_id: item, qty: 4, stock: true, allocate: false }])]);
  assert.equal((await sys("select status from ims.purchases where id=$1", [po]))[0].status, "partially_received");
  const stock = async () => (await sys("select qty_total::float t, qty_allocated::float a, qty_available::float f from ims.components where id=$1", [part]))[0];
  assert.deepEqual(await stock(), { t: 4, a: 0, f: 4 });
  await assert.rejects(as("inventory", "select ims.stock_item($1, 1)", [item]), /only 0 received/);
  await assert.rejects(as("inventory", "select ims.receive_items($1,$2)", [po, JSON.stringify([{ item_id: item, qty: 7 }])]), /More received than ordered/);

  // 4 free, 6 still to arrive for project One: project Two's shortage is what the shelf cannot cover
  const short = async () => (await sys("select project_id, shortage_qty::float s from ims.bom_status where component_id=$1", [part]));
  assert.equal((await short()).find((r) => r.project_id === p2).s, 1);

  const alloc = (p, q) => as("inventory", "select ims.move_stock($1)", [JSON.stringify({ component_id: part, type: "allocate", project_id: p, qty: q })]);
  const race = await Promise.allSettled([alloc(p1, 3), alloc(p2, 3)]);
  assert.equal(race.filter((r) => r.status === "fulfilled").length, 1, "the same stock cannot be allocated twice");
  assert.deepEqual(await stock(), { t: 4, a: 3, f: 1 });
  await assert.rejects(alloc(p2, 2), /available/);
  await assert.rejects(as("inventory", "select ims.move_stock($1)", [JSON.stringify({ component_id: part, type: "lost", qty: 2 })]), /available/);
  await assert.rejects(as("inventory", "update ims.components set qty_total=99 where id=$1", [part]), /permission denied/);
});

test("two simultaneous repayments cannot both spend the same outstanding amount", async () => {
  const po = await newPurchase(100);
  await advance("a", po, 100);
  const repay = () => post("treasurer", { type: "repayment", source: "external", receiver_id: M.a.id, purchase_id: po, amount_paise: 10000 });
  const r = await Promise.allSettled([repay(), repay()]);
  assert.equal(r.filter((x) => x.status === "fulfilled").length, 1);
});

test("deposit figures are never computed from only the rows a viewer can read", async () => {
  const of = async (who) => Object.fromEntries((await as(who, "select member_id, deposit from ims.fund_deposits($1)", [fund])).map((r) => [r.member_id, Number(r.deposit)]));
  await post("admin", { type: "fund_deposit", sender_id: M.e.id, fund_id: fund, amount_paise: 30000, verified: true });
  const truth = await of("treasurer");
  assert.ok(truth[M.e.id] >= 30000);
  assert.deepEqual(Object.keys(await of("f")), [M.f.id], "by default only their own row, never zeros for others");
  await sys("update ims.settings set member_totals_visible=true");
  try {
    assert.deepEqual(await of("f"), truth, "a member who may see totals sees the true ones");
  } finally { await sys("update ims.settings set member_totals_visible=false"); }
});

test("general members are limited to their own money and cannot escalate", async () => {
  const po = await newPurchase(100);
  await assert.rejects(post("a", { type: "advance", sender_id: M.b.id, purchase_id: po, amount_paise: 1 }), /your own/);
  const t = await post("a", { type: "advance", sender_id: M.a.id, purchase_id: po, amount_paise: 100, verified: true });
  assert.equal((await sys("select status from ims.transactions where id=$1", [t]))[0].status, "pending", "members cannot self-verify");
  await assert.rejects(as("a", "select ims.verify_txn($1)", [t]), /permission/);
  await assert.rejects(post("a", { type: "repayment", source: "external", receiver_id: M.a.id, amount_paise: 1 }), /permission/);
  assert.equal((await as("b", "select * from ims.transactions where id=$1", [t])).length, 0);
  assert.equal((await as("b", "select * from ims.member_private where member_id=$1", [M.a.id])).length, 0);
  assert.equal((await as("b", "select * from ims.audit_log")).length, 0);
  await assert.rejects(as("b", "insert into ims.member_roles select $1, id from ims.roles where name='Administrator'", [M.b.id]), /row-level security/);
  await assert.rejects(as("b", "insert into ims.transactions(type,occurred_at,amount_paise) values ('advance',now(),1)"), /permission denied/);
  await assert.rejects(as("b", "select ims.check_ledger($1)", [t]), /permission denied/);
  await assert.rejects(as("b", "select ims.bootstrap_admin('b@test.local','b')"), /permission denied/);
  await assert.rejects(as("procurement", "select ims.set_purchase_status($1,'approved')", [await newPurchase(10, {}, "procurement")]), /cannot approve/);
  await assert.rejects(as("treasurer", "select ims.set_purchase_status($1,'approved')", [await newPurchase(6000, {}, "b")]), /cannot approve/);
});

test("a member sees only the purchases, claims and files they are part of; admins see all", async () => {
  // an administrator lets General Members raise requests (Settings → Roles)
  await sys("update ims.roles set permissions = permissions || array['purchases.request'] where name='General Member'");
  const mine = await newPurchase(400, {}, "a"), theirs = await newPurchase(700, {}, "b");
  const paid = await post("a", { type: "advance", sender_id: M.a.id, purchase_id: mine, amount_paise: 40000 });
  await post("b", { type: "advance", sender_id: M.b.id, purchase_id: theirs, amount_paise: 70000 });
  const file = (who, po, category, n) => as(who, "select ims.add_document($1)", [JSON.stringify({ entity: "purchase", entity_id: po, sha256: n, path: n, file_name: n, mime: "application/pdf", size_bytes: 10, category })]);
  await file("b", theirs, "invoice", "bill-b");
  await file("b", theirs, "quotation", "quote-b");
  const both = await claim([mine, theirs]), other = await claim([await newPurchase(50)]);
  const ids = async (who, sql) => (await as(who, sql)).map((r) => r.id);
  for (const [table, col] of [["purchases", "id"], ["purchase_money", "purchase_id"], ["purchase_items", "purchase_id"], ["claim_purchases", "purchase_id"]]) {
    const sql = `select ${col} as id from ims.${table}`;
    const a = await ids("a", sql), admin = await ids("admin", sql);
    assert.ok(a.includes(mine) && !a.includes(theirs), `${table}: own only`);
    assert.ok(admin.includes(mine) && admin.includes(theirs), `${table}: admin sees all`);
  }
  const claims = await ids("a", "select id from ims.claims");
  assert.ok(claims.includes(both) && !claims.includes(other));
  assert.equal((await as("a", "select * from ims.documents where file_name in ('bill-b','quote-b')")).length, 0);
  assert.equal((await as("admin", "select * from ims.documents where file_name in ('bill-b','quote-b')")).length, 2);
  // the same UPI payment cannot be sent in again under another purchase, even by somebody who cannot see the first
  const ref = { type: "advance", sender_id: M.c.id, purchase_id: await newPurchase(20, {}, "c"), amount_paise: 2000, reference_no: "UPI-ONCE", idempotency_key: "once" };
  await post("c", ref);
  const used = async (who, amount, key) => (await as(who, "select ims.payment_already_used(' upi-once ',$1,$2) u", [amount, key]))[0].u;
  assert.equal(await used("a", 2000, "other"), true);
  assert.equal(await used("c", 2000, "once"), false, "a retry of the same request is not a duplicate");
  assert.equal(await used("a", 1999, "other"), false);
  // still readable after a rejection, so the reason can be shown
  await as("treasurer", "select ims.reject_txn($1,'wrong amount')", [paid]);
  assert.ok((await ids("a", "select id from ims.purchases")).includes(mine));
  // a project's cost is the full figure or nothing, never the sum of what the viewer may open
  const project = (await as("admin", "insert into ims.projects(name) values ('Cost') returning id"))[0].id;
  await advance("b", await newPurchase(900, { project_id: project }), 900);
  const cost = async (who) => (await as(who, "select ims.project_spent($1) v", [project]))[0].v;
  assert.equal(await cost("a"), null);
  assert.equal(Number(await cost("admin")), 90000);
  await sys("update ims.roles set permissions = array_remove(permissions,'purchases.request') where name='General Member'");
});

test("2FA: an administrator can save the setting, and nobody can read secrets or setup links", async () => {
  const set = (who, on) => as(who, "update ims.settings set require_mfa=$1 where true returning id", [on]);
  assert.equal((await set("admin", true)).length, 1);
  assert.equal((await set("a", false)).length, 0);
  await set("admin", false);
  for (const t of ["mfa_totp", "auth_tokens"]) await assert.rejects(as("admin", `select * from ims.${t}`), /permission denied/);
});

test("a plain member is read-only: no purchases, stock or BOM writes, but own payments still work", async () => {
  const item = JSON.stringify({ supplier_id: supplier, items: [{ name: "Part", qty: 1, unit_price_paise: 100 }] });
  await assert.rejects(as("c", "select ims.save_purchase($1)", [item]), /permission/);
  assert.ok((await as("b", "select ims.save_purchase($1) id", [item]))[0].id, "a role with purchases.request may request");
  const tool = (await sys("insert into ims.components(name,is_tool,qty_total) values ('Drill',true,2) returning id"))[0].id;
  await assert.rejects(as("c", "select ims.move_stock($1)", [JSON.stringify({ component_id: tool, type: "borrow", qty: 1 })]), /permission/);
  const pr = (await sys("insert into ims.projects(name, lead_id) values ('Rover',$1) returning id", [M.c.id]))[0].id;
  await assert.rejects(as("c", "select ims.add_bom_entry($1)", [JSON.stringify({ project_id: pr, component_id: tool, required_qty: 1 })]), /permission/);
  await assert.rejects(as("c", "update ims.projects set name='x' where id=$1 returning id", [pr]).then((r) => { if (!r.length) throw new Error("permission: no row updated"); }), /permission/);
  const po = await newPurchase(100);
  assert.ok(await post("c", { type: "advance", sender_id: M.c.id, purchase_id: po, amount_paise: 100 }), "own payment still allowed");
});

test("split_purchase: shares unpaid, or buyer paid first, both repay each person only their share", async () => {
  const split = (po, buyer, shares) => as("admin", "select ims.split_purchase($1) n", [JSON.stringify({ purchase_id: po, buyer_id: M[buyer].id, verified: true, shares: shares.map(([n, r]) => ({ member_id: M[n].id, paise: r * 100 })) })]);
  const bears = async (po) => Object.fromEntries((await as("admin", "select holder, contributed from ims.purchase_contributors($1)", [po])).map((r) => [r.holder, Number(r.contributed)]));
  const four = [["a", 250], ["b", 250], ["c", 250], ["d", 250]];
  // 1. nothing paid yet: everyone's share is their own payment
  const po1 = await newPurchase(1000);
  assert.equal((await split(po1, "a", four))[0].n, 4);
  assert.deepEqual(await bears(po1), { a: 25000, b: 25000, c: 25000, d: 25000 });
  assert.equal((await sys("select ordered_by from ims.purchases where id=$1", [po1]))[0].ordered_by, M.a.id);
  // 2. buyer paid it all first: the others' shares move off the buyer
  const po2 = await newPurchase(1000);
  await advance("a", po2, 1000);
  assert.equal((await split(po2, "a", four))[0].n, 3);
  assert.deepEqual(await bears(po2), { a: 25000, b: 25000, c: 25000, d: 25000 });
  assert.equal(await spent(po2), 100000, "club expenditure is unchanged by the split");
  await assert.rejects(split(po2, "a", four), /already recorded/, "running it twice adds nothing");
  await assert.rejects(split(po2, "a", [["a", 600], ["b", 600]]), /more than the purchase total/);
  const c = await claim([po2]); await receive(c, 1000);
  const got = Object.fromEntries((await suggest(c)).map((r) => [r.holder, Number(r.suggested)]));
  assert.deepEqual(got, { a: 25000, b: 25000, c: 25000, d: 25000 });
});

test("a member-list manager cannot take over a privileged account or re-enable demo purge", async () => {
  await sys("insert into ims.roles(name, permissions) values ('Member Secretary','{members.manage,self.write}')");
  await sys("insert into ims.member_roles select $1, id from ims.roles where name='Member Secretary'", [M.e.id]);
  await assert.rejects(as("e", "update ims.members set auth_user_id=$1 where id=$2", [M.e.uid, M.admin.id]), /permission denied/);
  const u = (await sys("insert into auth.users(email) values ('x@test.local') returning id"))[0].id;
  const lead = (await sys("insert into ims.members(full_name) values ('No login lead') returning id"))[0].id;
  await sys("insert into ims.member_roles select $1, id from ims.roles where name='Treasurer'", [lead]);
  await assert.rejects(as("e", "select ims.link_login($1,$2)", [lead, u]), /roles.manage/);
  await assert.rejects(as("e", "update ims.members set status='inactive' where id=$1", [M.treasurer.id]), /administrator/);
  await assert.rejects(as("admin", "update ims.settings set demo_mode=true"), /permission denied/);
});

test("approval limit, former members and the activity log", async () => {
  const po = await newPurchase(6000, {}, "b");
  await as("admin", "select ims.set_purchase_status($1,'approved')", [po]);
  await assert.rejects(sys("delete from ims.audit_log"), /cannot be changed/);
  await as("admin", "update ims.members set status='graduated' where id=$1", [M.f.id]);
  assert.ok((await as("f", "select * from ims.transactions")).length > 0, "history stays visible to its owner");
  assert.equal((await as("f", "select * from ims.purchases")).length, 0);
  await assert.rejects(post("f", { type: "fund_deposit", sender_id: M.f.id, fund_id: fund, amount_paise: 1 }), /permission/);
  assert.ok((await as("admin", "select * from ims.audit_log where entity='transactions'")).length > 0);
});

test("opening balances cannot be counted twice", async () => {
  const u = (await sys("insert into auth.users(email) values ('g@test.local') returning id"))[0].id;
  M.g = { uid: u, id: (await sys("insert into ims.members(full_name, auth_user_id) values ('g',$1) returning id", [u]))[0].id };
  const open = () => post("treasurer", { type: "opening_balance", receiver_id: M.g.id, amount_paise: 5000, occurred_at: "2026-04-01T00:00:00+05:30" });
  await open();
  await assert.rejects(open(), /already exists/);
  const po = await newPurchase(50);
  await assert.rejects(advance("g", po, 50, { occurred_at: "2026-03-15T10:00:00+05:30" }), /as of 01\/04\/2026.*double count/);
  // money owed to a member says nothing about their deposits, so older deposit history can still be entered
  await post("treasurer", { type: "fund_deposit", sender_id: M.g.id, fund_id: fund, amount_paise: 2000, occurred_at: "2026-03-15T10:00:00+05:30" });
  await advance("g", po, 50);
});

test("year report splits on Indian dates, carries balances forward and is for finance only", async () => {
  const before = await as("admin", "select * from ims.year_report(4)");
  const po = (await as("admin", "select ims.save_purchase($1) id", [JSON.stringify({ supplier_id: supplier, is_historical: true, purchase_date: "2019-03-31", items: [{ name: "Old part", qty: 1, unit_price_paise: 90000 }] })]))[0].id;
  await post("treasurer", { type: "advance", sender_id: M.a.id, purchase_id: po, amount_paise: 50000, occurred_at: "2019-03-31T23:30:00+05:30", is_historical: true });
  await post("treasurer", { type: "advance", sender_id: M.b.id, purchase_id: po, amount_paise: 40000, occurred_at: "2019-04-01T00:30:00+05:30", is_historical: true });
  const rows = await as("admin", "select * from ims.year_report(4)");
  const year = Object.fromEntries(rows.map((r) => [r.yr, r]));
  assert.equal(Number(year[2018].spent), 50000);
  assert.equal(Number(year[2019].spent), 40000);
  assert.equal(Number(year[2019].owed_members), Number(year[2018].owed_members) + 40000);
  assert.equal(rows.reduce((n, r) => n + Number(r.spent), 0), await expenditure());
  assert.equal(Number(rows[0].owed_members), Number(before[0].owed_members) + 90000);
  await assert.rejects(as("a", "select * from ims.year_report(4)"), /permission|allowed/i);
});

test("a claim can be made for a purchase nobody has paid yet, but nobody is repaid from it", async () => {
  const po = await newPurchase(1000); // approved, no payment recorded
  const id = (await as("treasurer", "select ims.save_claim($1) id", [JSON.stringify({ purchases: [{ purchase_id: po }] })]))[0].id;
  const [row] = await sys("select claimed from ims.claim_stats($1)", [id]);
  assert.equal(Number(row.claimed), 100000);
  await assert.rejects(as("treasurer", "select ims.save_claim($1)", [JSON.stringify({ purchases: [{ purchase_id: po }] })]), /already fully claimed/);
  for (const stage of ["submitted", "approved"]) await as("treasurer", "select ims.set_claim_stage($1)", [JSON.stringify({ id, stage })]);
  await receive(id, 1000);
  assert.deepEqual(await suggest(id), []); // nobody paid, so nobody is owed yet
  await advance("a", po, 1000);
  assert.equal((await suggest(id)).reduce((n, r) => n + Number(r.suggested), 0), 100000);
});

test("deleting a member: only without history, never yourself or the last administrator, only with permission", async () => {
  const clean = (await sys("insert into ims.members(full_name) values ('No History') returning id"))[0].id;
  await assert.rejects(as("a", "select ims.delete_member($1)", [clean]), /permission|allowed/i);
  assert.equal((await as("admin", "select ims.delete_member($1) u", [clean]))[0].u, null);
  assert.equal((await sys("select count(*)::int n from ims.members where id=$1", [clean]))[0].n, 0);

  const withHistory = M.f; // gets a record, then cannot be deleted
  const po = await newPurchase(100);
  await advance("f", po, 100);
  await assert.rejects(as("admin", "select ims.delete_member($1)", [withHistory.id]), /Archived instead/);
  assert.equal((await sys("select count(*)::int n from ims.members where id=$1", [withHistory.id]))[0].n, 1);

  await assert.rejects(as("admin", "select ims.delete_member($1)", [M.admin.id]), /your own account/);
  await assert.rejects(as("treasurer", "select ims.delete_member($1)", [M.admin.id]), /permission|allowed|administrator/i);

  // a second administrator can be deleted by the first
  const uid = (await sys("insert into auth.users(email) values ('admin2@test.local') returning id"))[0].id;
  const two = (await sys("insert into ims.members(full_name, auth_user_id) values ('Second Admin', $1) returning id", [uid]))[0].id;
  await sys("insert into ims.member_roles select $1, id from ims.roles where name='Administrator'", [two]);
  M.admin2 = { uid, id: two };
  await assert.rejects(as("admin2", "select ims.delete_member($1)", [two]), /your own account/);
  assert.equal((await as("admin", "select ims.delete_member($1) u", [two]))[0].u, uid);
  await sys("delete from auth.users where id=$1", [uid]);
});

test("a bill is split equally between the people sharing it, per bill, and repaid per bill", async () => {
  const po = await newPurchase(500);
  const who = [M.a, M.b, M.c, M.d, M.e].map((m) => m.id);
  await as("admin", "select ims.set_participants($1,$2::uuid[])", [po, who]);
  let rows = await as("admin", "select * from ims.bill_contributions() where purchase_id=$1", [po]);
  assert.equal(rows.length, 5);
  assert.ok(rows.every((r) => Number(r.share) === 10000 && Number(r.contributed) === 0));
  // someone with no permission cannot change the split
  await assert.rejects(as("a", "select ims.set_participants($1,$2::uuid[])", [po, [M.a.id]]), /permission/i);

  // each pays their share
  for (const n of ["a", "b", "c", "d", "e"]) await advance(n, po, 100);
  rows = await as("admin", "select * from ims.bill_contributions() where purchase_id=$1", [po]);
  assert.ok(rows.every((r) => Number(r.contributed) === 10000 && Number(r.owed) === 10000));
  // paid contributors cannot be removed from the bill
  await assert.rejects(as("admin", "select ims.set_participants($1,$2::uuid[])", [po, who.slice(1)]), /already paid/);

  // the club is repaid for this bill only: each gets their own share back, nobody else's
  const cl = await claim([po]);
  await receive(cl, 500);
  const dist = await as("treasurer", "select * from ims.suggest_distribution($1)", [cl]);
  assert.equal(dist.length, 5);
  assert.ok(dist.every((r) => Number(r.suggested) === 10000));
  await as("treasurer", "select ims.confirm_distribution($1)", [JSON.stringify({ claim_id: cl, lines: dist.map((r) => ({ purchase_id: r.purchase_id, member_id: r.member_id, amount_paise: r.suggested })) })]);
  rows = await as("admin", "select * from ims.bill_contributions() where purchase_id=$1", [po]);
  assert.ok(rows.every((r) => Number(r.owed) === 0 && Number(r.returned) === 10000));
});

test("a late contributor changes everyone's share, and rebalancing moves the money between people", async () => {
  const po = await newPurchase(300);
  await as("admin", "select ims.set_participants($1,$2::uuid[])", [po, [M.a.id, M.b.id, M.c.id]]);
  for (const n of ["a", "b", "c"]) await advance(n, po, 100);
  await as("admin", "select ims.set_participants($1,$2::uuid[])", [po, [M.a.id, M.b.id, M.c.id, M.d.id]]);
  let rows = await as("admin", "select * from ims.bill_contributions() where purchase_id=$1", [po]);
  assert.ok(rows.every((r) => Number(r.share) === 7500));
  // d pays a, b and c 25 each... one transfer per overpaid person
  for (const n of ["a", "b", "c"])
    await post("admin", { type: "member_transfer", sender_id: M.d.id, receiver_id: M[n].id, purchase_id: po, amount_paise: 2500, verified: true });
  rows = await as("admin", "select * from ims.bill_contributions() where purchase_id=$1", [po]);
  assert.ok(rows.every((r) => Number(r.contributed) === 7500 && Number(r.owed) === 7500));
  assert.equal(rows.length, 4);
  // the remainder paise go to the first people so the shares always add up to the bill
  const odd = await newPurchase(100);
  await as("admin", "select ims.set_participants($1,$2::uuid[])", [odd, [M.a.id, M.b.id, M.c.id]]);
  rows = await as("admin", "select * from ims.bill_contributions() where purchase_id=$1", [odd]);
  assert.equal(rows.reduce((t, r) => t + Number(r.share), 0), 10000);
});

test("demo data loads, reconciles and can be removed", async () => {
  execFileSync("bash", ["tests/reset-db.sh", "ims_demo"], { stdio: "pipe" });
  const c = new pg.Client({ connectionString: `${ADMIN}/ims_demo` });
  await c.connect();
  try {
    await c.query("select ims.load_demo_data()");
    for (const r of (await c.query("select * from ims.reconcile()")).rows)
      if (!r.check_name.startsWith("Transactions awaiting")) assert.equal(Number(r.problems), 0, r.check_name);
    await c.query("select ims.purge_demo_data('DELETE DEMO DATA')");
    for (const t of ["transactions", "postings", "purchases", "members", "components", "audit_log"])
      assert.ok((await c.query(`select count(*)::int n from ims.${t}`)).rows[0].n <= (t === "audit_log" ? 1 : 0), t);
  } finally { await c.end(); }
});
