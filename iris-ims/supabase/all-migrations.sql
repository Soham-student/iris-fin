BEGIN;
-- ===== 0001_schema.sql =====
-- IRIS Management System: tables. All money is stored as integer paise.
create schema if not exists ims;

create table ims.settings (
  id boolean primary key default true check (id),
  org_name text not null default 'IRIS',
  logo_text text not null default 'IR',
  logo_data text check (length(logo_data) < 200000),
  po_prefix text not null default 'IRIS-PO-',
  max_file_mb int not null default 10 check (max_file_mb between 1 and 25),
  proofs_visible_to_all boolean not null default false,
  member_totals_visible boolean not null default true,
  fy_start_month int not null default 4 check (fy_start_month between 1 and 12),
  ay_start_month int not null default 7 check (ay_start_month between 1 and 12),
  demo_mode boolean not null default false
);
insert into ims.settings default values;

-- Configurable lists. Departments can nest (department -> subteam).
create table ims.lookups (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('department','component_category','subsystem','project_category','location','unit','batch','payment_method')),
  name text not null check (length(trim(name)) > 0),
  parent_id uuid references ims.lookups(id),
  unique (kind, name)
);

create sequence ims.member_seq;
create table ims.members (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  code text not null unique default 'IRIS-M-' || to_char(nextval('ims.member_seq'), 'FM999999999000'),
  full_name text not null check (length(trim(full_name)) > 0),
  department_id uuid references ims.lookups(id),
  year_of_study int check (year_of_study between 1 and 8),
  club_title text,
  batch text,
  joined_on date,
  status text not null default 'active' check (status in ('active','inactive','graduated','alumni','archived')),
  photo_doc_id uuid,
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);
create index on ims.members (full_name);

-- Contact details live apart from the directory so they can be protected separately.
create table ims.member_private (
  member_id uuid primary key references ims.members(id) on delete cascade,
  email text unique,
  phone text,
  roll_no text unique
);

create table ims.member_teams (
  member_id uuid not null references ims.members(id) on delete cascade,
  team_id uuid not null references ims.lookups(id) on delete cascade,
  primary key (member_id, team_id)
);

create table ims.roles (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  permissions text[] not null default '{}',
  is_system boolean not null default false
);
create table ims.member_roles (
  member_id uuid not null references ims.members(id) on delete cascade,
  role_id uuid not null references ims.roles(id) on delete cascade,
  primary key (member_id, role_id)
);
-- Which role may approve purchases up to which amount (null = no limit).
create table ims.approval_rules (
  role_id uuid primary key references ims.roles(id) on delete cascade,
  max_paise bigint check (max_paise > 0)
);

create table ims.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  website text,
  phone text,
  notes text,
  is_demo boolean not null default false
);

create sequence ims.project_seq;
create table ims.projects (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default 'IRIS-PRJ-' || to_char(nextval('ims.project_seq'), 'FM999999999000'),
  name text not null,
  description text,
  category text,
  department_id uuid references ims.lookups(id),
  lead_id uuid references ims.members(id),
  start_date date,
  deadline date,
  budget_paise bigint not null default 0 check (budget_paise >= 0),
  status text not null default 'active' check (status in ('planning','active','on_hold','completed','cancelled')),
  notes text,
  is_demo boolean not null default false,
  check (deadline is null or start_date is null or deadline >= start_date)
);
create table ims.project_members (
  project_id uuid not null references ims.projects(id) on delete cascade,
  member_id uuid not null references ims.members(id) on delete cascade,
  primary key (project_id, member_id)
);

create sequence ims.part_seq;
create table ims.components (
  id uuid primary key default gen_random_uuid(),
  part_id text not null unique default 'IRIS-P-' || to_char(nextval('ims.part_seq'), 'FM9999999990000'),
  name text not null,
  category text not null default 'Miscellaneous',
  specs text,
  unit text not null default 'pcs',
  unit_cost_paise bigint not null default 0 check (unit_cost_paise >= 0),
  location text,
  supplier_id uuid references ims.suppliers(id),
  min_stock numeric(12,3) not null default 0 check (min_stock >= 0),
  is_tool boolean not null default false,
  notes text,
  photo_doc_id uuid,
  qty_total numeric(12,3) not null default 0 check (qty_total >= 0),
  qty_damaged numeric(12,3) not null default 0 check (qty_damaged >= 0),
  qty_allocated numeric(12,3) not null default 0 check (qty_allocated >= 0),
  qty_borrowed numeric(12,3) not null default 0 check (qty_borrowed >= 0),
  qty_available numeric(12,3) generated always as (qty_total - qty_damaged - qty_allocated - qty_borrowed) stored,
  is_demo boolean not null default false,
  updated_at timestamptz not null default now(),
  constraint stock_never_negative check (qty_total - qty_damaged - qty_allocated - qty_borrowed >= 0)
);
create index on ims.components (name);
create index on ims.components (category);

create table ims.project_allocations (
  component_id uuid not null references ims.components(id),
  project_id uuid not null references ims.projects(id),
  qty numeric(12,3) not null check (qty >= 0),
  primary key (component_id, project_id)
);
create table ims.tool_loans (
  component_id uuid not null references ims.components(id),
  member_id uuid not null references ims.members(id),
  qty numeric(12,3) not null check (qty >= 0),
  primary key (component_id, member_id)
);

create table ims.bom_entries (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references ims.projects(id) on delete cascade,
  component_id uuid not null references ims.components(id),
  subsystem text not null default 'Miscellaneous',
  required_qty numeric(12,3) not null check (required_qty > 0),
  est_unit_cost_paise bigint not null default 0 check (est_unit_cost_paise >= 0),
  supplier_id uuid references ims.suppliers(id),
  url text,
  priority int not null default 2 check (priority between 1 and 3),
  responsible_id uuid references ims.members(id),
  notes text,
  created_at timestamptz not null default now(),
  unique (project_id, component_id)
);
create index on ims.bom_entries (component_id);

create sequence ims.po_seq;
create table ims.purchases (
  id uuid primary key default gen_random_uuid(),
  po_no text not null unique,
  purchase_date date not null default current_date,
  supplier_id uuid references ims.suppliers(id),
  mode text not null default 'online' check (mode in ('online','cod','offline')),
  supplier_order_id text,
  invoice_no text,
  project_id uuid references ims.projects(id),
  requested_by uuid references ims.members(id),
  ordered_by uuid references ims.members(id),
  approved_by uuid references ims.members(id),
  approved_at timestamptz,
  status text not null default 'requested' check (status in ('requested','awaiting_approval','approved','ordered','shipped','partially_received','delivered','cancelled')),
  gst_paise bigint not null default 0 check (gst_paise >= 0),
  shipping_paise bigint not null default 0 check (shipping_paise >= 0),
  discount_paise bigint not null default 0 check (discount_paise >= 0),
  total_paise bigint not null default 0 check (total_paise >= 0),
  payment_method text,
  expected_date date,
  delivered_date date,
  notes text,
  invoice_not_required boolean not null default false,
  is_historical boolean not null default false,
  is_demo boolean not null default false,
  idempotency_key text unique,
  created_at timestamptz not null default now()
);
create index on ims.purchases (purchase_date desc);
create index on ims.purchases (status);
create index on ims.purchases (project_id);
create index on ims.purchases (supplier_id);
-- The same supplier invoice must not be entered twice.
create unique index purchases_invoice_once on ims.purchases (supplier_id, lower(invoice_no))
  where invoice_no is not null and status <> 'cancelled';

create table ims.purchase_items (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references ims.purchases(id) on delete cascade,
  name text not null,
  component_id uuid references ims.components(id),
  bom_entry_id uuid references ims.bom_entries(id) on delete set null,
  url text,
  qty numeric(12,3) not null check (qty > 0),
  unit_price_paise bigint not null check (unit_price_paise >= 0),
  received_qty numeric(12,3) not null default 0,
  stocked_qty numeric(12,3) not null default 0,
  check (received_qty >= 0 and received_qty <= qty),
  check (stocked_qty >= 0 and stocked_qty <= received_qty)
);
create index on ims.purchase_items (purchase_id);
create index on ims.purchase_items (bom_entry_id);
create index on ims.purchase_items (component_id);

create table ims.funds (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  department_id uuid references ims.lookups(id),
  project_id uuid references ims.projects(id),
  contribution_paise bigint not null default 0 check (contribution_paise >= 0),
  is_active boolean not null default true
);
create table ims.fund_targets (
  fund_id uuid not null references ims.funds(id) on delete cascade,
  member_id uuid not null references ims.members(id) on delete cascade,
  target_paise bigint not null check (target_paise >= 0),
  primary key (fund_id, member_id)
);

create sequence ims.claim_seq;
create table ims.claims (
  id uuid primary key default gen_random_uuid(),
  claim_no text not null unique default 'IRIS-RC-' || to_char(nextval('ims.claim_seq'), 'FM9999999990000'),
  stage text not null default 'documents_pending' check (stage in ('documents_pending','ready','submitted','under_review','approved','partially_received','fully_received','rejected')),
  approved_paise bigint check (approved_paise >= 0),
  submitted_on date,
  approved_on date,
  college_ref text,
  remarks text,
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);
create table ims.claim_purchases (
  claim_id uuid not null references ims.claims(id) on delete cascade,
  purchase_id uuid not null references ims.purchases(id),
  claimed_paise bigint not null check (claimed_paise > 0),
  primary key (claim_id, purchase_id)
);
create index on ims.claim_purchases (purchase_id);

-- The ledger. One row per real-world money event; effects are recorded in ims.postings.
create sequence ims.txn_seq;
create table ims.transactions (
  id uuid primary key default gen_random_uuid(),
  txn_no text not null unique default 'IRIS-TXN-' || to_char(nextval('ims.txn_seq'), 'FM999999999000000'),
  type text not null check (type in ('advance','member_transfer','fund_deposit','fund_purchase','college_receipt','repayment','fund_restore','supplier_refund','fund_withdrawal','adjustment','opening_balance')),
  occurred_at timestamptz not null,
  sender_id uuid references ims.members(id),
  receiver_id uuid references ims.members(id),
  counterparty text,
  amount_paise bigint not null check (amount_paise > 0),
  purchase_id uuid references ims.purchases(id),
  project_id uuid references ims.projects(id),
  claim_id uuid references ims.claims(id),
  fund_id uuid references ims.funds(id),
  method text,
  reference_no text,
  description text,
  recorded_by uuid references ims.members(id),
  verified_by uuid references ims.members(id),
  verified_at timestamptz,
  status text not null default 'pending' check (status in ('pending','verified','rejected')),
  reject_reason text,
  reverses_id uuid unique references ims.transactions(id),
  reversed boolean not null default false,
  idempotency_key text unique,
  is_historical boolean not null default false,
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);
create index on ims.transactions (occurred_at desc, id);
create index on ims.transactions (sender_id, occurred_at desc);
create index on ims.transactions (receiver_id, occurred_at desc);
create index on ims.transactions (purchase_id);
create index on ims.transactions (project_id);
create index on ims.transactions (claim_id);
create index on ims.transactions (status) where status = 'pending';
create index on ims.transactions (recorded_by);
-- The same bank/UPI payment must not be recorded twice.
create unique index txn_reference_once on ims.transactions
  (lower(reference_no), type, amount_paise, coalesce(purchase_id, '00000000-0000-0000-0000-000000000000'), coalesce(sender_id, '00000000-0000-0000-0000-000000000000'))
  where reference_no is not null and reverses_id is null and not reversed and status <> 'rejected';

create table ims.postings (
  id bigint generated always as identity primary key,
  txn_id uuid not null references ims.transactions(id),
  kind text not null check (kind in ('spend','claim','contrib','returned','fund_cash','deposit','college_cash')),
  member_id uuid references ims.members(id),
  fund_id uuid references ims.funds(id),
  purchase_id uuid references ims.purchases(id),
  claim_id uuid references ims.claims(id),
  amount_paise bigint not null,
  active boolean not null default true
);
create index on ims.postings (txn_id);
create index on ims.postings (kind, member_id) include (amount_paise, fund_id) where active;
create index on ims.postings (kind, purchase_id) include (amount_paise, member_id, fund_id) where active;
create index on ims.postings (kind, fund_id) include (amount_paise, member_id) where active;
create index on ims.postings (kind, claim_id) include (amount_paise, purchase_id) where active;

create table ims.stock_movements (
  id uuid primary key default gen_random_uuid(),
  component_id uuid not null references ims.components(id),
  type text not null check (type in ('stock_in','stock_out','allocate','return','borrow','damaged','repaired','lost','adjustment','transfer')),
  qty numeric(12,3) not null,
  project_id uuid references ims.projects(id),
  member_id uuid references ims.members(id),
  from_location text,
  to_location text,
  purchase_item_id uuid references ims.purchase_items(id),
  note text,
  created_at timestamptz not null default now()
);
create index on ims.stock_movements (component_id, created_at desc);
create index on ims.stock_movements (project_id, component_id);
create index on ims.stock_movements (purchase_item_id);

-- Files live in private object storage; only metadata is kept here.
create table ims.documents (
  id uuid primary key default gen_random_uuid(),
  sha256 text not null,
  path text not null unique,
  thumb_path text,
  file_name text not null,
  mime text not null check (mime in ('image/png','image/jpeg','image/webp','application/pdf','text/csv','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')),
  size_bytes bigint not null check (size_bytes > 0),
  category text not null check (category in ('invoice','payment_proof','quotation','reimbursement','bom','datasheet','project','photo','other')),
  uploaded_by uuid references ims.members(id),
  created_at timestamptz not null default now(),
  unique (sha256, category)
);
create index on ims.documents (category, created_at desc);
create table ims.document_links (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references ims.documents(id) on delete cascade,
  member_id uuid references ims.members(id),
  purchase_id uuid references ims.purchases(id),
  transaction_id uuid references ims.transactions(id),
  claim_id uuid references ims.claims(id),
  project_id uuid references ims.projects(id),
  component_id uuid references ims.components(id),
  check (num_nonnulls(member_id, purchase_id, transaction_id, claim_id, project_id, component_id) = 1),
  unique nulls not distinct (document_id, member_id, purchase_id, transaction_id, claim_id, project_id, component_id)
);
create index on ims.document_links (transaction_id);
create index on ims.document_links (purchase_id);
create index on ims.document_links (claim_id);
create index on ims.document_links (project_id);
create index on ims.document_links (document_id);

create table ims.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid,
  action text not null,
  entity text not null,
  entity_id text,
  label text,
  old_values jsonb,
  new_values jsonb
);
create index on ims.audit_log (at desc);
create index on ims.audit_log (entity, entity_id);

create table ims.rate_limits (
  key text not null,
  window_start timestamptz not null,
  hits int not null default 1,
  primary key (key, window_start)
);
-- ===== 0002_logic.sql =====
-- Business rules. Every money and stock change goes through these functions,
-- each of which runs in a single database transaction and checks permissions itself.

---------------------------------------------------------------- identity
create function ims.me() returns uuid language sql stable security definer set search_path = ims, public as
$$ select id from ims.members where auth_user_id = auth.uid() $$;

-- True only for direct database sessions (SQL editor, migrations), never for app users.
create function ims.is_system() returns boolean language sql stable as
$$ select auth.uid() is null and coalesce(current_setting('role', true), 'none') in ('none','postgres','service_role','') $$;

create function ims.has_perm(p text) returns boolean language sql stable security definer set search_path = ims, public as
$$ select exists (
     select 1 from ims.members m
     join ims.member_roles mr on mr.member_id = m.id
     join ims.roles r on r.id = mr.role_id
     where m.auth_user_id = auth.uid() and m.status = 'active'
       and (p = any(r.permissions) or '*' = any(r.permissions))) $$;

create function ims.is_active() returns boolean language sql stable security definer set search_path = ims, public as
$$ select ims.is_system() or exists (select 1 from ims.members where auth_user_id = auth.uid() and status = 'active') $$;

create function ims.need(p text) returns void language plpgsql stable security definer set search_path = ims, public as
$$ begin
  if not (ims.is_system() or ims.has_perm(p)) then
    raise exception 'You do not have permission for this action (%).', p using errcode = '42501';
  end if;
end $$;

create function ims.hit_rate_limit(p_key text, p_max int, p_window_s int) returns boolean
language plpgsql security definer set search_path = ims, public as
$$ declare w timestamptz; n int;
begin
  w := to_timestamp(floor(extract(epoch from now()) / p_window_s) * p_window_s);
  insert into ims.rate_limits(key, window_start) values (p_key, w)
    on conflict (key, window_start) do update set hits = ims.rate_limits.hits + 1 returning hits into n;
  delete from ims.rate_limits where key = p_key and window_start < w;
  return n <= p_max;
end $$;

---------------------------------------------------------------- ledger
create function ims.claim_stats(p_claim uuid, out claimed bigint, out approved bigint, out received bigint, out held bigint)
language sql stable security definer set search_path = ims, public as
$$ select
  coalesce((select sum(claimed_paise) from ims.claim_purchases where claim_id = p_claim), 0)::bigint,
  (select approved_paise from ims.claims where id = p_claim),
  coalesce((select sum(p.amount_paise) from ims.postings p join ims.transactions t on t.id = p.txn_id
            where p.active and p.kind = 'college_cash' and p.claim_id = p_claim and t.type = 'college_receipt'), 0)::bigint,
  coalesce((select sum(amount_paise) from ims.postings where active and kind = 'college_cash' and claim_id = p_claim), 0)::bigint $$;

create function ims.refresh_claim_stage(p_claim uuid) returns void language plpgsql security definer set search_path = ims, public as
$$ declare s record; c ims.claims%rowtype; target bigint;
begin
  select * into c from ims.claims where id = p_claim;
  select * into s from ims.claim_stats(p_claim);
  target := coalesce(c.approved_paise, s.claimed);
  update ims.claims set stage =
    case when s.received > 0 and s.received >= target then 'fully_received'
         when s.received > 0 then 'partially_received'
         when c.stage in ('partially_received','fully_received') then 'approved'
         else c.stage end
  where id = p_claim;
end $$;

-- Invariants that must hold after any change to the ledger.
create function ims.check_ledger(p_txn uuid) returns void language plpgsql security definer set search_path = ims, public as
$$ declare r record; v bigint;
begin
  for r in select distinct kind, member_id, fund_id, purchase_id, claim_id from ims.postings where txn_id = p_txn loop
    if r.kind = 'claim' then
      select coalesce(sum(amount_paise),0) into v from ims.postings
        where active and kind = 'claim' and purchase_id is not distinct from r.purchase_id
          and member_id is not distinct from r.member_id and fund_id is not distinct from r.fund_id;
      if v < 0 then raise exception 'This is more than the outstanding amount for this person or fund (short by â‚¹%). Record a financial adjustment first if it is intended.', to_char(-v/100.0, 'FM999999990.00'); end if;
    elsif r.kind = 'fund_cash' then
      select coalesce(sum(amount_paise),0) into v from ims.postings where active and kind = 'fund_cash' and fund_id = r.fund_id;
      if v < 0 then raise exception 'The common fund does not have enough balance (short by â‚¹%).', to_char(-v/100.0, 'FM999999990.00'); end if;
    elsif r.kind = 'deposit' then
      select coalesce(sum(amount_paise),0) into v from ims.postings where active and kind = 'deposit' and fund_id = r.fund_id and member_id = r.member_id;
      if v < 0 then raise exception 'A member cannot withdraw more than they have deposited.'; end if;
    elsif r.kind = 'spend' then
      select coalesce(sum(amount_paise),0) into v from ims.postings where active and kind = 'spend' and purchase_id = r.purchase_id;
      if v > (select total_paise from ims.purchases where id = r.purchase_id) then
        raise exception 'Payments would exceed the purchase total. Check for a duplicate entry. For member-to-member money use "Member transfer", not a second payment.';
      end if;
      if v < 0 then raise exception 'Refunds cannot exceed what was paid for this purchase.'; end if;
    elsif r.kind = 'college_cash' then
      select coalesce(sum(amount_paise),0) into v from ims.postings where active and kind = 'college_cash' and claim_id = r.claim_id;
      if v < 0 then raise exception 'This is more than the college money still held for this claim.'; end if;
    end if;
  end loop;
end $$;

create function ims.post_txn(p jsonb) returns uuid language plpgsql security definer set search_path = ims, public as
$$
declare
  v_me uuid := ims.me();
  v_type text := p->>'type';
  v_amt bigint := (p->>'amount_paise')::bigint;
  v_at timestamptz := coalesce((p->>'occurred_at')::timestamptz, now());
  v_cover timestamptz;
  v_s uuid := nullif(p->>'sender_id','')::uuid;
  v_r uuid := nullif(p->>'receiver_id','')::uuid;
  v_po uuid := nullif(p->>'purchase_id','')::uuid;
  v_claim uuid := nullif(p->>'claim_id','')::uuid;
  v_fund uuid := nullif(p->>'fund_id','')::uuid;
  v_project uuid := nullif(p->>'project_id','')::uuid;
  v_source text := coalesce(p->>'source','');
  v_dir int := case when p->>'direction' = 'decrease' then -1 else 1 end;
  v_key text := nullif(p->>'idempotency_key','');
  v_finance boolean := ims.is_system() or ims.has_perm('finance.manage');
  v_verified boolean;
  v_id uuid;
  v_party uuid;
  v_po_row ims.purchases%rowtype;
  v_ok bigint;
begin
  perform pg_advisory_xact_lock(918273);          -- one financial write at a time
  if v_key is not null then
    select id into v_id from ims.transactions where idempotency_key = v_key;
    if found then return v_id; end if;            -- double click / retry: nothing new is posted
  end if;
  if v_amt is null or v_amt <= 0 then raise exception 'Amount must be greater than zero.'; end if;
  if v_at > now() + interval '1 day' then raise exception 'The transaction date cannot be in the future.'; end if;

  if v_type in ('advance','fund_deposit','member_transfer') then
    if not v_finance then
      perform ims.need('self.write');
      if v_type = 'member_transfer' then
        if v_me is distinct from v_s and v_me is distinct from v_r then raise exception 'You can only record transfers you sent or received.' using errcode='42501'; end if;
      elsif v_me is distinct from v_s then raise exception 'You can only record your own payments.' using errcode='42501';
      end if;
    end if;
  else
    perform ims.need('finance.manage');
  end if;
  v_verified := v_finance and coalesce((p->>'verified')::boolean, v_type not in ('advance','member_transfer','fund_deposit'));

  if v_po is not null then
    select * into v_po_row from ims.purchases where id = v_po;
    if not found then raise exception 'Purchase not found.'; end if;
    if v_po_row.status = 'cancelled' and v_type <> 'supplier_refund' then raise exception 'This purchase is cancelled.'; end if;
    v_project := coalesce(v_po_row.project_id, v_project);
  end if;

  -- Required parties for each type.
  if v_type = 'advance' and (v_s is null or v_po is null) then raise exception 'A personal advance needs the paying member and the purchase.'; end if;
  if v_type = 'member_transfer' then
    if v_s is null or v_r is null or v_po is null then raise exception 'A member transfer needs sender, receiver and purchase.'; end if;
    if v_s = v_r then raise exception 'Sender and receiver must be different members.'; end if;
  end if;
  if v_type = 'fund_deposit' and (v_s is null or v_fund is null) then raise exception 'A deposit needs the member and the fund.'; end if;
  if v_type = 'fund_purchase' and (v_fund is null or v_po is null) then raise exception 'A fund purchase needs the fund and the purchase.'; end if;
  if v_type = 'fund_withdrawal' and (v_fund is null or v_r is null) then raise exception 'A withdrawal needs the fund and the member.'; end if;
  if v_type = 'college_receipt' and v_claim is null then raise exception 'Choose the reimbursement claim.'; end if;
  if v_type = 'fund_restore' and (v_fund is null or v_claim is null or v_po is null) then raise exception 'Restoring the fund needs fund, claim and purchase.'; end if;
  if v_type = 'supplier_refund' and (v_po is null or (v_r is null and v_fund is null)) then raise exception 'A refund needs the purchase and who received the money.'; end if;
  if v_type = 'repayment' then
    if v_r is null then raise exception 'Choose the member being repaid.'; end if;
    if v_source not in ('college','fund','external') then raise exception 'Choose where the repayment money came from.'; end if;
    if v_source = 'college' and v_claim is null then raise exception 'Choose the claim the money came from.'; end if;
    if v_source = 'fund' and v_fund is null then raise exception 'Choose the fund.'; end if;
  end if;
  if v_type in ('adjustment','opening_balance') then
    if num_nonnulls(v_r, v_fund) <> 1 then raise exception 'Choose either a member or a fund.'; end if;
    if v_type = 'adjustment' and length(trim(coalesce(p->>'description',''))) < 5 then raise exception 'An adjustment needs a written reason.'; end if;
  end if;

  -- Opening balances and history must not count the same money twice. A member's opening balance is money owed
  -- to them, so it only covers records that change what is owed; a fund's opening balance covers that fund's cash.
  if v_type = 'opening_balance' then
    if exists (select 1 from ims.transactions where type='opening_balance' and not reversed and reverses_id is null and status<>'rejected'
               and receiver_id is not distinct from v_r and fund_id is not distinct from v_fund) then
      raise exception 'An opening balance already exists for this member or fund.';
    end if;
    if exists (select 1 from ims.transactions t where t.status<>'rejected' and not t.reversed and t.reverses_id is null and t.occurred_at <= v_at
               and ((v_r is not null and ((t.type in ('advance','member_transfer') and t.sender_id = v_r)
                                       or (t.type in ('member_transfer','repayment','supplier_refund','adjustment') and t.receiver_id = v_r)))
                    or (v_fund is not null and t.fund_id = v_fund))) then
      raise exception 'There are already transactions on or before this date, so an opening balance would count them twice.';
    end if;
  else
    select max(o.occurred_at) into v_cover from ims.transactions o
     where o.type='opening_balance' and not o.reversed and o.reverses_id is null and o.status<>'rejected' and o.occurred_at >= v_at
       and ((v_type in ('advance','member_transfer') and o.receiver_id = v_s)
         or (v_type in ('member_transfer','repayment','supplier_refund','adjustment') and o.receiver_id = v_r)
         or (o.receiver_id is null and o.fund_id = v_fund));
    if v_cover is not null then
      raise exception 'This date is already covered by the opening balance as of %. Adding it again would double count.',
        to_char(v_cover at time zone 'Asia/Kolkata', 'DD/MM/YYYY HH24:MI');
    end if;
  end if;

  insert into ims.transactions(type, occurred_at, sender_id, receiver_id, counterparty, amount_paise, purchase_id, project_id, claim_id, fund_id,
      method, reference_no, description, recorded_by, verified_by, verified_at, status, idempotency_key, is_historical, is_demo)
  values (v_type, v_at, v_s, v_r,
      coalesce(nullif(p->>'counterparty',''), case
        when v_type in ('advance','fund_purchase') then (select name from ims.suppliers where id = v_po_row.supplier_id)
        when v_type = 'college_receipt' then 'College' end),
      v_amt, v_po, v_project, v_claim, v_fund, nullif(p->>'method',''), nullif(trim(p->>'reference_no'),''), nullif(p->>'description',''),
      v_me, case when v_verified then v_me end, case when v_verified then now() end,
      case when v_verified then 'verified' else 'pending' end, v_key,
      coalesce((p->>'is_historical')::boolean, false), coalesce((p->>'is_demo')::boolean, false))
  returning id into v_id;

  if v_type = 'advance' then
    insert into ims.postings(txn_id,kind,member_id,purchase_id,amount_paise) values
      (v_id,'spend',null,v_po,v_amt), (v_id,'claim',v_s,v_po,v_amt), (v_id,'contrib',v_s,v_po,v_amt);
  elsif v_type = 'member_transfer' then
    -- Moves responsibility between members. No 'spend' row, so club expenditure is unchanged.
    insert into ims.postings(txn_id,kind,member_id,purchase_id,amount_paise) values
      (v_id,'claim',v_r,v_po,-v_amt), (v_id,'contrib',v_r,v_po,-v_amt),
      (v_id,'claim',v_s,v_po,v_amt),  (v_id,'contrib',v_s,v_po,v_amt);
  elsif v_type = 'fund_deposit' then
    insert into ims.postings(txn_id,kind,member_id,fund_id,amount_paise) values
      (v_id,'fund_cash',null,v_fund,v_amt), (v_id,'deposit',v_s,v_fund,v_amt);
  elsif v_type = 'fund_purchase' then
    insert into ims.postings(txn_id,kind,fund_id,purchase_id,amount_paise) values
      (v_id,'fund_cash',v_fund,v_po,-v_amt), (v_id,'spend',null,v_po,v_amt), (v_id,'claim',v_fund,v_po,v_amt);
  elsif v_type = 'fund_withdrawal' then
    insert into ims.postings(txn_id,kind,member_id,fund_id,amount_paise) values
      (v_id,'fund_cash',null,v_fund,-v_amt), (v_id,'deposit',v_r,v_fund,-v_amt);
  elsif v_type = 'college_receipt' then
    declare s record; c ims.claims%rowtype;
    begin
      select * into c from ims.claims where id = v_claim;
      if c.stage in ('rejected','documents_pending','ready') then raise exception 'Submit the claim to the college before recording money received.'; end if;
      select * into s from ims.claim_stats(v_claim);
      if s.received + v_amt > coalesce(c.approved_paise, s.claimed) then raise exception 'This is more than the college still owes on this claim.'; end if;
    end;
    insert into ims.postings(txn_id,kind,claim_id,amount_paise) values (v_id,'college_cash',v_claim,v_amt);
  elsif v_type = 'repayment' then
    insert into ims.postings(txn_id,kind,member_id,purchase_id,amount_paise) values
      (v_id,'claim',v_r,v_po,-v_amt), (v_id,'returned',v_r,v_po,v_amt);
    if v_source = 'college' then
      insert into ims.postings(txn_id,kind,claim_id,purchase_id,amount_paise) values (v_id,'college_cash',v_claim,v_po,-v_amt);
    elsif v_source = 'fund' then
      insert into ims.postings(txn_id,kind,fund_id,purchase_id,amount_paise) values
        (v_id,'fund_cash',v_fund,v_po,-v_amt), (v_id,'claim',v_fund,v_po,v_amt);
    end if;
  elsif v_type = 'fund_restore' then
    insert into ims.postings(txn_id,kind,fund_id,claim_id,purchase_id,amount_paise) values
      (v_id,'claim',v_fund,null,v_po,-v_amt), (v_id,'college_cash',null,v_claim,v_po,-v_amt), (v_id,'fund_cash',v_fund,null,v_po,v_amt);
  elsif v_type = 'supplier_refund' then
    v_party := case when v_fund is null then v_r end;
    insert into ims.postings(txn_id,kind,purchase_id,amount_paise) values (v_id,'spend',v_po,-v_amt);
    insert into ims.postings(txn_id,kind,member_id,fund_id,purchase_id,amount_paise) values (v_id,'claim',v_party,v_fund,v_po,-v_amt);
    if v_fund is null then
      insert into ims.postings(txn_id,kind,member_id,purchase_id,amount_paise) values (v_id,'contrib',v_r,v_po,-v_amt);
    else
      insert into ims.postings(txn_id,kind,fund_id,purchase_id,amount_paise) values (v_id,'fund_cash',v_fund,v_po,v_amt);
    end if;
  elsif v_type in ('adjustment','opening_balance') then
    if v_fund is not null then
      insert into ims.postings(txn_id,kind,fund_id,amount_paise) values (v_id,'fund_cash',v_fund,v_amt*v_dir);
    else
      insert into ims.postings(txn_id,kind,member_id,purchase_id,amount_paise) values (v_id,'claim',v_r,v_po,v_amt*v_dir);
      if v_type = 'opening_balance' then
        insert into ims.postings(txn_id,kind,member_id,amount_paise) values (v_id,'contrib',v_r,v_amt);
      end if;
    end if;
  else
    raise exception 'Unknown transaction type.';
  end if;

  perform ims.check_ledger(v_id);

  -- Repayments may only draw on money whose original payment has been verified.
  if v_type in ('repayment','fund_restore') then
    select coalesce(sum(x.amount_paise),0) into v_ok from ims.postings x join ims.transactions t on t.id = x.txn_id
      where x.active and x.kind='claim' and x.purchase_id is not distinct from v_po
        and x.member_id is not distinct from (case when v_type='repayment' then v_r end)
        and x.fund_id is not distinct from (case when v_type='fund_restore' then v_fund end)
        and (x.amount_paise < 0 or t.status = 'verified');
    if v_ok < 0 then raise exception 'This exceeds the verified outstanding balance. Verify the original payment first.'; end if;
  end if;
  if v_claim is not null then perform ims.refresh_claim_stage(v_claim); end if;
  return v_id;
end $$;

-- Record several contributors to one purchase (or several fund deposits) in one step.
create function ims.post_many(p jsonb) returns int language plpgsql security definer set search_path = ims, public as
$$ declare item jsonb; n int := 0;
begin
  for item in select * from jsonb_array_elements(p) loop
    perform ims.post_txn(item); n := n + 1;
  end loop;
  return n;
end $$;

create function ims.verify_txn(p_id uuid) returns void language plpgsql security definer set search_path = ims, public as
$$ begin
  perform ims.need('finance.manage');
  perform pg_advisory_xact_lock(918273);
  update ims.transactions set status='verified', verified_by=ims.me(), verified_at=now() where id=p_id and status='pending';
  if not found then raise exception 'Only pending transactions can be verified.'; end if;
end $$;

create function ims.reject_txn(p_id uuid, p_reason text) returns void language plpgsql security definer set search_path = ims, public as
$$ begin
  perform ims.need('finance.manage');
  perform pg_advisory_xact_lock(918273);
  if length(trim(coalesce(p_reason,''))) < 3 then raise exception 'Give a reason for rejecting.'; end if;
  update ims.transactions set status='rejected', reject_reason=p_reason where id=p_id and status='pending';
  if not found then raise exception 'Only pending transactions can be rejected. Reverse a verified one instead.'; end if;
  update ims.postings set active=false where txn_id=p_id;
  perform ims.check_ledger(p_id);
end $$;

-- Corrections never edit or delete: an equal and opposite entry is added.
create function ims.reverse_txn(p_id uuid, p_reason text) returns uuid language plpgsql security definer set search_path = ims, public as
$$ declare t ims.transactions%rowtype; v_id uuid;
begin
  perform ims.need('finance.manage');
  perform pg_advisory_xact_lock(918273);
  if length(trim(coalesce(p_reason,''))) < 3 then raise exception 'Give a reason for the reversal.'; end if;
  select * into t from ims.transactions where id=p_id for update;
  if not found or t.status <> 'verified' or t.reversed or t.reverses_id is not null then
    raise exception 'Only a verified transaction that has not already been reversed can be reversed.';
  end if;
  insert into ims.transactions(type,occurred_at,sender_id,receiver_id,counterparty,amount_paise,purchase_id,project_id,claim_id,fund_id,method,description,
      recorded_by,verified_by,verified_at,status,reverses_id,is_demo)
  values (t.type,now(),t.sender_id,t.receiver_id,t.counterparty,t.amount_paise,t.purchase_id,t.project_id,t.claim_id,t.fund_id,t.method,
      'Reversal of ' || t.txn_no || ': ' || p_reason, ims.me(), ims.me(), now(), 'verified', t.id, t.is_demo)
  returning id into v_id;
  insert into ims.postings(txn_id,kind,member_id,fund_id,purchase_id,claim_id,amount_paise)
    select v_id,kind,member_id,fund_id,purchase_id,claim_id,-amount_paise from ims.postings where txn_id=p_id;
  update ims.transactions set reversed=true where id=p_id;
  perform ims.check_ledger(v_id);
  if t.claim_id is not null then
    perform ims.refresh_claim_stage(t.claim_id);
  end if;
  return v_id;
end $$;
-- ===== 0003_workflow.sql =====
---------------------------------------------------------------- purchases
create function ims.po_defaults() returns trigger language plpgsql security definer set search_path = ims, public as
$$ begin
  if new.po_no is null then new.po_no := (select po_prefix from ims.settings) || to_char(nextval('ims.po_seq'), 'FM9999999990000'); end if;
  return new;
end $$;
create trigger po_no before insert on ims.purchases for each row execute function ims.po_defaults();

create function ims.can_approve(p_total bigint) returns boolean language sql stable security definer set search_path = ims, public as
$$ select ims.is_system() or exists (
     select 1 from ims.members m join ims.member_roles mr on mr.member_id=m.id join ims.roles r on r.id=mr.role_id
     left join ims.approval_rules a on a.role_id=r.id
     where m.auth_user_id=auth.uid() and m.status='active'
       and ('*' = any(r.permissions) or ('purchases.approve' = any(r.permissions) and a.role_id is not null and (a.max_paise is null or a.max_paise >= p_total)))) $$;

create function ims.save_purchase(p jsonb) returns uuid language plpgsql security definer set search_path = ims, public as
$$
declare
  v_me uuid := ims.me();
  v_id uuid := nullif(p->>'id','')::uuid;
  v_mgr boolean := ims.is_system() or ims.has_perm('purchases.manage') or ims.has_perm('finance.manage');
  v_old ims.purchases%rowtype;
  item jsonb; v_keep uuid[] := '{}'; v_item uuid; v_total bigint; v_paid bigint;
  v_hist boolean := coalesce((p->>'is_historical')::boolean, false);
begin
  perform pg_advisory_xact_lock(918273);
  if v_id is null then
    if nullif(p->>'idempotency_key','') is not null then
      select id into v_id from ims.purchases where idempotency_key = p->>'idempotency_key';
      if found then return v_id; end if;
    end if;
    if not v_mgr then perform ims.need('self.write'); end if;
    if v_hist and not v_mgr then raise exception 'Only procurement or finance can enter historical purchases.' using errcode='42501'; end if;
  else
    select * into v_old from ims.purchases where id = v_id for update;
    if not found then raise exception 'Purchase not found.'; end if;
    if v_old.status = 'cancelled' then raise exception 'A cancelled purchase cannot be edited.'; end if;
    if not v_mgr and not (v_old.requested_by = v_me and v_old.status in ('requested','awaiting_approval')) then
      raise exception 'You can only edit your own request before it is approved.' using errcode='42501';
    end if;
  end if;
  if jsonb_array_length(coalesce(p->'items','[]')) = 0 then raise exception 'Add at least one item.'; end if;

  if v_id is null then
    insert into ims.purchases(po_no, purchase_date, requested_by, status, is_historical, is_demo, idempotency_key)
    values (null, coalesce(nullif(p->>'purchase_date','')::date, current_date),
            coalesce(case when ims.is_system() or ims.has_perm('settings.manage') then nullif(p->>'requested_by','')::uuid end, v_me),
            case when v_hist then 'delivered' else 'requested' end, v_hist, coalesce((p->>'is_demo')::boolean,false), nullif(p->>'idempotency_key',''))
    returning id into v_id;
  end if;
  update ims.purchases set
    purchase_date = coalesce(nullif(p->>'purchase_date','')::date, purchase_date),
    supplier_id = nullif(p->>'supplier_id','')::uuid,
    mode = coalesce(nullif(p->>'mode',''), 'online'),
    supplier_order_id = nullif(p->>'supplier_order_id',''),
    invoice_no = nullif(trim(p->>'invoice_no'),''),
    project_id = nullif(p->>'project_id','')::uuid,
    ordered_by = nullif(p->>'ordered_by','')::uuid,
    gst_paise = coalesce((p->>'gst_paise')::bigint,0),
    shipping_paise = coalesce((p->>'shipping_paise')::bigint,0),
    discount_paise = coalesce((p->>'discount_paise')::bigint,0),
    payment_method = nullif(p->>'payment_method',''),
    expected_date = nullif(p->>'expected_date','')::date,
    notes = nullif(p->>'notes',''),
    invoice_not_required = coalesce((p->>'invoice_not_required')::boolean,false)
  where id = v_id;

  for item in select * from jsonb_array_elements(p->'items') loop
    v_item := nullif(item->>'id','')::uuid;
    if v_item is null then
      insert into ims.purchase_items(purchase_id,name,component_id,bom_entry_id,url,qty,unit_price_paise)
      values (v_id, item->>'name', nullif(item->>'component_id','')::uuid, nullif(item->>'bom_entry_id','')::uuid,
              nullif(item->>'url',''), (item->>'qty')::numeric, (item->>'unit_price_paise')::bigint) returning id into v_item;
      if v_hist and v_old.id is null then update ims.purchase_items set received_qty = qty where id = v_item; end if;
    else
      update ims.purchase_items set name=item->>'name', url=nullif(item->>'url',''), qty=(item->>'qty')::numeric,
             unit_price_paise=(item->>'unit_price_paise')::bigint where id=v_item and purchase_id=v_id;
    end if;
    v_keep := v_keep || v_item;
  end loop;
  if exists (select 1 from ims.purchase_items where purchase_id=v_id and not id = any(v_keep) and received_qty > 0) then
    raise exception 'Items that have already been received cannot be removed.';
  end if;
  delete from ims.purchase_items where purchase_id=v_id and not id = any(v_keep);

  select coalesce(sum(round(qty * unit_price_paise)),0) into v_total from ims.purchase_items where purchase_id = v_id;
  select v_total + gst_paise + shipping_paise - discount_paise into v_total from ims.purchases where id = v_id;
  if v_total < 0 then raise exception 'The discount is larger than the purchase.'; end if;
  select coalesce(sum(amount_paise),0) into v_paid from ims.postings where active and kind='spend' and purchase_id=v_id;
  if v_total < v_paid then raise exception 'The total cannot be lower than what has already been paid. Record a supplier refund first.'; end if;
  update ims.purchases set total_paise = v_total where id = v_id;
  return v_id;
end $$;

create function ims.set_purchase_status(p_id uuid, p_status text) returns void language plpgsql security definer set search_path = ims, public as
$$
declare po ims.purchases%rowtype; v_me uuid := ims.me(); v_mgr boolean := ims.is_system() or ims.has_perm('purchases.manage');
begin
  perform pg_advisory_xact_lock(918273);
  select * into po from ims.purchases where id=p_id for update;
  if not found then raise exception 'Purchase not found.'; end if;
  if p_status = 'awaiting_approval' and po.status = 'requested' then
    if not v_mgr and po.requested_by is distinct from v_me then perform ims.need('purchases.manage'); end if;
  elsif p_status = 'approved' and po.status in ('requested','awaiting_approval') then
    if not ims.can_approve(po.total_paise) then raise exception 'Your role cannot approve a purchase of this amount.' using errcode='42501'; end if;
    if po.requested_by = v_me and not ims.has_perm('*') then raise exception 'You cannot approve your own request.' using errcode='42501'; end if;
    update ims.purchases set approved_by=v_me, approved_at=now() where id=p_id;
  elsif (p_status='ordered' and po.status='approved') or (p_status='shipped' and po.status='ordered') then
    perform ims.need('purchases.manage');
    if p_status='ordered' then update ims.purchases set ordered_by = coalesce(ordered_by, v_me) where id=p_id; end if;
  elsif p_status='cancelled' and po.status in ('requested','awaiting_approval','approved','ordered','shipped') then
    if not (v_mgr or (po.requested_by = v_me and po.status in ('requested','awaiting_approval'))) then perform ims.need('purchases.manage'); end if;
    if (select coalesce(sum(amount_paise),0) from ims.postings where active and kind='spend' and purchase_id=p_id) <> 0 then
      raise exception 'Money has been paid for this purchase. Record the supplier refund before cancelling.';
    end if;
  else
    raise exception 'A purchase cannot move from "%" to "%".', replace(po.status,'_',' '), replace(p_status,'_',' ');
  end if;
  update ims.purchases set status=p_status where id=p_id;
end $$;

---------------------------------------------------------------- inventory
create function ims.move_stock(p jsonb) returns uuid language plpgsql security definer set search_path = ims, public as
$$
declare
  v_c uuid := (p->>'component_id')::uuid; v_type text := p->>'type';
  v_q numeric := coalesce((p->>'qty')::numeric, 0);
  v_pr uuid := nullif(p->>'project_id','')::uuid;
  v_me uuid := ims.me();
  v_for uuid := coalesce(nullif(p->>'for_member_id','')::uuid, ims.me());
  c ims.components%rowtype; v_alloc numeric; v_id uuid; v_inv boolean := ims.is_system() or ims.has_perm('inventory.manage');
begin
  select * into c from ims.components where id=v_c for update;   -- serialises movements of this part
  if not found then raise exception 'Component not found.'; end if;

  if v_type = 'borrow' or (v_type = 'return' and v_pr is null) then
    if not c.is_tool then raise exception 'Only reusable tools can be borrowed and returned.'; end if;
    if not v_inv then
      perform ims.need('self.write');
      if v_for is distinct from v_me then raise exception 'You can only borrow or return for yourself.' using errcode='42501'; end if;
    end if;
    if v_for is null then raise exception 'Choose the member.'; end if;
  elsif v_type in ('allocate','return') then
    if not (v_inv or exists (select 1 from ims.projects where id=v_pr and lead_id=v_me and ims.is_active())) then perform ims.need('inventory.manage'); end if;
  else
    perform ims.need('inventory.manage');
  end if;

  if v_type <> 'transfer' then
    if v_type = 'adjustment' then
      if v_q = 0 then raise exception 'Enter a non-zero quantity.'; end if;
      if length(trim(coalesce(p->>'note',''))) < 3 then raise exception 'A stock adjustment needs a reason.'; end if;
    elsif v_q <= 0 then raise exception 'Quantity must be greater than zero.';
    end if;
  end if;
  if v_type = 'allocate' and v_pr is null then raise exception 'Choose the project.'; end if;
  if v_type in ('stock_out','damaged','lost','allocate','borrow') and not (v_type='stock_out' and v_pr is not null) and v_q > c.qty_available then
    raise exception 'Only % % of % available. The rest is allocated, borrowed or damaged.', c.qty_available::float, c.unit, c.name;
  end if;

  if v_type = 'stock_in' then update ims.components set qty_total = qty_total + v_q where id=v_c;
  elsif v_type = 'stock_out' and v_pr is null then update ims.components set qty_total = qty_total - v_q where id=v_c;
  elsif v_type = 'stock_out' or (v_type = 'return' and v_pr is not null) then
    select qty into v_alloc from ims.project_allocations where component_id=v_c and project_id=v_pr;
    if coalesce(v_alloc,0) < v_q then raise exception 'This project only has % allocated.', coalesce(v_alloc,0)::float; end if;
    update ims.project_allocations set qty = qty - v_q where component_id=v_c and project_id=v_pr;
    update ims.components set qty_allocated = qty_allocated - v_q, qty_total = qty_total - case when v_type='stock_out' then v_q else 0 end where id=v_c;
  elsif v_type = 'allocate' then
    insert into ims.project_allocations values (v_c, v_pr, v_q)
      on conflict (component_id, project_id) do update set qty = ims.project_allocations.qty + excluded.qty;
    update ims.components set qty_allocated = qty_allocated + v_q where id=v_c;
  elsif v_type = 'borrow' then
    insert into ims.tool_loans values (v_c, v_for, v_q)
      on conflict (component_id, member_id) do update set qty = ims.tool_loans.qty + excluded.qty;
    update ims.components set qty_borrowed = qty_borrowed + v_q where id=v_c;
  elsif v_type = 'return' then
    select qty into v_alloc from ims.tool_loans where component_id=v_c and member_id=v_for;
    if coalesce(v_alloc,0) < v_q then raise exception 'This member has only % borrowed.', coalesce(v_alloc,0)::float; end if;
    update ims.tool_loans set qty = qty - v_q where component_id=v_c and member_id=v_for;
    update ims.components set qty_borrowed = qty_borrowed - v_q where id=v_c;
  elsif v_type = 'damaged' then update ims.components set qty_damaged = qty_damaged + v_q where id=v_c;
  elsif v_type = 'repaired' then
    if v_q > c.qty_damaged then raise exception 'Only % damaged.', c.qty_damaged::float; end if;
    update ims.components set qty_damaged = qty_damaged - v_q where id=v_c;
  elsif v_type = 'lost' then update ims.components set qty_total = qty_total - v_q where id=v_c;
  elsif v_type = 'adjustment' then
    if c.qty_available + v_q < 0 then raise exception 'This would make stock negative. Return allocations first.'; end if;
    update ims.components set qty_total = qty_total + v_q where id=v_c;
  elsif v_type = 'transfer' then
    if coalesce(trim(p->>'location'),'') = '' then raise exception 'Enter the new location.'; end if;
    v_q := c.qty_total;
    update ims.components set location = p->>'location' where id=v_c;
  else raise exception 'Unknown movement type.';
  end if;
  update ims.components set updated_at = now() where id=v_c;

  insert into ims.stock_movements(component_id,type,qty,project_id,member_id,from_location,to_location,purchase_item_id,note)
  values (v_c, v_type, v_q, v_pr, case when v_type in ('borrow','return') and v_pr is null then v_for else v_me end,
          case when v_type='transfer' then c.location end, case when v_type='transfer' then p->>'location' end,
          nullif(p->>'purchase_item_id','')::uuid, nullif(p->>'note',''))
  returning id into v_id;
  return v_id;
end $$;

-- Add received goods to stock. stocked_qty <= received_qty makes double entry impossible.
create function ims.stock_item(p_item uuid, p_qty numeric, p_component uuid default null, p_allocate boolean default true)
returns uuid language plpgsql security definer set search_path = ims, public as
$$
declare i ims.purchase_items%rowtype; po ims.purchases%rowtype; v_c uuid; v_q numeric; v_need numeric;
begin
  if not (ims.is_system() or ims.has_perm('inventory.manage')) then perform ims.need('inventory.manage'); end if;
  select * into i from ims.purchase_items where id=p_item for update;
  if not found then raise exception 'Item not found.'; end if;
  select * into po from ims.purchases where id=i.purchase_id;
  v_q := coalesce(p_qty, i.received_qty - i.stocked_qty);
  if v_q <= 0 or v_q > i.received_qty - i.stocked_qty then
    raise exception '% has only % received and not yet added to stock.', i.name, (i.received_qty - i.stocked_qty)::float;
  end if;
  v_c := coalesce(i.component_id, p_component);
  if v_c is null then
    insert into ims.components(name, supplier_id, unit_cost_paise, is_demo) values (i.name, po.supplier_id, i.unit_price_paise, po.is_demo) returning id into v_c;
  else
    update ims.components set unit_cost_paise = i.unit_price_paise, supplier_id = coalesce(po.supplier_id, supplier_id) where id = v_c;
  end if;
  update ims.purchase_items set stocked_qty = stocked_qty + v_q, component_id = v_c where id = p_item;
  perform ims.move_stock(jsonb_build_object('component_id', v_c, 'type','stock_in','qty', v_q, 'purchase_item_id', p_item,
                                            'project_id', po.project_id, 'note', 'Received on ' || po.po_no));
  if p_allocate and i.bom_entry_id is not null then
    select greatest(b.required_qty - coalesce((select qty from ims.project_allocations a where a.component_id=b.component_id and a.project_id=b.project_id),0), 0)
      into v_need from ims.bom_entries b where b.id = i.bom_entry_id and b.component_id = v_c;
    if coalesce(v_need,0) > 0 then
      perform ims.move_stock(jsonb_build_object('component_id', v_c, 'type','allocate','qty', least(v_q, v_need),
        'project_id', (select project_id from ims.bom_entries where id=i.bom_entry_id), 'note', 'Auto-allocated from ' || po.po_no));
    end if;
  end if;
  return v_c;
end $$;

create function ims.receive_items(p_purchase uuid, p_lines jsonb, p_date date default current_date) returns void
language plpgsql security definer set search_path = ims, public as
$$
declare po ims.purchases%rowtype; l jsonb; v_q numeric; v_inv boolean;
begin
  v_inv := ims.is_system() or ims.has_perm('inventory.manage');
  if not v_inv then perform ims.need('purchases.manage'); end if;
  select * into po from ims.purchases where id=p_purchase for update;
  if po.status not in ('approved','ordered','shipped','partially_received','delivered') then
    raise exception 'Approve and order the purchase before receiving items.';
  end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    v_q := coalesce((l->>'qty')::numeric, 0);
    if v_q < 0 then raise exception 'Quantity cannot be negative.'; end if;
    update ims.purchase_items set received_qty = received_qty + v_q
      where id=(l->>'item_id')::uuid and purchase_id=p_purchase and received_qty + v_q <= qty;
    if not found then raise exception 'More received than ordered.'; end if;
    if coalesce((l->>'stock')::boolean,false) then
      if exists (select 1 from ims.purchase_items where id=(l->>'item_id')::uuid and received_qty > stocked_qty) then
        perform ims.stock_item((l->>'item_id')::uuid, null, nullif(l->>'component_id','')::uuid, coalesce((l->>'allocate')::boolean, true));
      end if;
    end if;
  end loop;
  if not exists (select 1 from ims.purchase_items where purchase_id=p_purchase and received_qty < qty) then
    update ims.purchases set status='delivered', delivered_date=coalesce(delivered_date, p_date) where id=p_purchase;
  elsif exists (select 1 from ims.purchase_items where purchase_id=p_purchase and received_qty > 0) then
    update ims.purchases set status='partially_received' where id=p_purchase;
  end if;
end $$;

---------------------------------------------------------------- BOM
create function ims.add_bom_entry(p jsonb) returns uuid language plpgsql security definer set search_path = ims, public as
$$
declare v_pr uuid := (p->>'project_id')::uuid; v_c uuid := nullif(p->>'component_id','')::uuid; v_id uuid; v_name text := trim(coalesce(p->>'name',''));
begin
  if not (ims.is_system() or ims.has_perm('bom.edit') or (ims.has_perm('self.write') and (
       exists (select 1 from ims.project_members where project_id=v_pr and member_id=ims.me())
       or exists (select 1 from ims.projects where id=v_pr and lead_id=ims.me())))) then
    raise exception 'You can only edit the BOM of projects you belong to.' using errcode='42501';
  end if;
  if v_c is null then
    if v_name = '' then raise exception 'Pick an existing part or enter a new part name.'; end if;
    select id into v_c from ims.components where lower(name)=lower(v_name) limit 1;
    if v_c is null then
      insert into ims.components(name, category, specs, notes, unit_cost_paise)
      values (v_name, coalesce(nullif(p->>'category',''),'Miscellaneous'), nullif(p->>'specs',''), nullif(p->>'description',''),
              coalesce((p->>'est_unit_cost_paise')::bigint,0)) returning id into v_c;
    end if;
  end if;
  insert into ims.bom_entries(project_id,component_id,subsystem,required_qty,est_unit_cost_paise,supplier_id,url,priority,responsible_id,notes)
  values (v_pr, v_c, coalesce(nullif(p->>'subsystem',''),'Miscellaneous'), (p->>'required_qty')::numeric,
          coalesce((p->>'est_unit_cost_paise')::bigint,0), nullif(p->>'supplier_id','')::uuid, nullif(p->>'url',''),
          coalesce((p->>'priority')::int,2), nullif(p->>'responsible_id','')::uuid, nullif(p->>'notes',''))
  returning id into v_id;
  return v_id;
end $$;

---------------------------------------------------------------- reimbursements
create function ims.save_claim(p jsonb) returns uuid language plpgsql security definer set search_path = ims, public as
$$
declare v_id uuid; l jsonb; v_po uuid; v_amt bigint; v_paid bigint; v_used bigint; v_no text;
begin
  perform ims.need('finance.manage');
  perform pg_advisory_xact_lock(918273);
  if jsonb_array_length(coalesce(p->'purchases','[]')) = 0 then raise exception 'Select at least one purchase.'; end if;
  insert into ims.claims(remarks, is_demo) values (nullif(p->>'remarks',''), coalesce((p->>'is_demo')::boolean,false)) returning id into v_id;
  for l in select * from jsonb_array_elements(p->'purchases') loop
    v_po := (l->>'purchase_id')::uuid;
    select po_no into v_no from ims.purchases where id=v_po;
    select coalesce(sum(amount_paise),0) into v_paid from ims.postings where active and kind='spend' and purchase_id=v_po;
    select coalesce(sum(case when c.stage='rejected' then 0 else cp.claimed_paise end),0) into v_used
      from ims.claim_purchases cp join ims.claims c on c.id=cp.claim_id where cp.purchase_id=v_po;
    v_amt := coalesce(nullif(l->>'claimed_paise','')::bigint, v_paid - v_used);
    if v_amt <= 0 then raise exception '% has nothing left to claim (not paid yet, or already claimed).', v_no; end if;
    if v_amt > v_paid - v_used then raise exception '% : claim is more than the unclaimed paid amount.', v_no; end if;
    insert into ims.claim_purchases values (v_id, v_po, v_amt);
  end loop;
  return v_id;
end $$;

create function ims.set_claim_stage(p jsonb) returns void language plpgsql security definer set search_path = ims, public as
$$
declare v_id uuid := (p->>'id')::uuid; v_stage text := p->>'stage'; s record; v_app bigint := nullif(p->>'approved_paise','')::bigint;
        v_date date := coalesce(nullif(p->>'date','')::date, current_date); c ims.claims%rowtype;
begin
  perform ims.need('finance.manage');
  perform pg_advisory_xact_lock(918273);
  select * into c from ims.claims where id=v_id for update;
  select * into s from ims.claim_stats(v_id);
  if v_stage not in ('documents_pending','ready','submitted','under_review','approved','rejected') then raise exception 'Received stages are set automatically from receipts.'; end if;
  if s.received > 0 and v_stage <> 'approved' then raise exception 'Money has already been received on this claim.'; end if;
  if v_app is not null and (v_app > s.claimed or v_app < s.received) then raise exception 'Approved amount must be between the received and claimed amounts.'; end if;
  if c.stage = 'rejected' and v_stage <> 'rejected' and exists (
      select 1 from ims.claim_purchases cp where cp.claim_id=v_id and cp.claimed_paise >
        (select coalesce(sum(amount_paise),0) from ims.postings where active and kind='spend' and purchase_id=cp.purchase_id)
        - (select coalesce(sum(o.claimed_paise),0) from ims.claim_purchases o join ims.claims oc on oc.id=o.claim_id
           where o.purchase_id=cp.purchase_id and o.claim_id<>v_id and oc.stage<>'rejected')) then
    raise exception 'These purchases have since been claimed elsewhere.';
  end if;
  update ims.claims set stage=v_stage,
    approved_paise = case when v_stage='approved' then coalesce(v_app, approved_paise, s.claimed) else approved_paise end,
    submitted_on = case when v_stage='submitted' then v_date else submitted_on end,
    approved_on = case when v_stage='approved' then v_date else approved_on end,
    college_ref = coalesce(nullif(p->>'college_ref',''), college_ref),
    remarks = coalesce(nullif(p->>'remarks',''), remarks)
  where id=v_id;
  if v_stage='approved' and s.received > 0 then perform ims.refresh_claim_stage(v_id); end if;
end $$;

-- Proposed split of money held for a claim, pro rata to verified outstanding amounts. Nothing is posted.
create function ims.suggest_distribution(p_claim uuid)
returns table (purchase_id uuid, po_no text, member_id uuid, fund_id uuid, holder text, outstanding bigint, suggested bigint)
language plpgsql stable security definer set search_path = ims, public as
$$
#variable_conflict use_column
declare v_held bigint; cp record; v_done bigint; v_share bigint; v_tot bigint;
begin
  perform ims.need('finance.view');
  select held into v_held from ims.claim_stats(p_claim);
  for cp in select c.purchase_id, c.claimed_paise, po.po_no from ims.claim_purchases c join ims.purchases po on po.id=c.purchase_id
            where c.claim_id=p_claim order by po.purchase_date, po.po_no loop
    select coalesce(-sum(x.amount_paise),0) into v_done from ims.postings x where x.active and x.kind='college_cash' and x.claim_id=p_claim and x.purchase_id=cp.purchase_id;
    select coalesce(sum(o.amt),0) into v_tot from (
      select sum(x.amount_paise) filter (where x.amount_paise<0 or t.status='verified') as amt
      from ims.postings x join ims.transactions t on t.id=x.txn_id
      where x.active and x.kind='claim' and x.purchase_id=cp.purchase_id group by x.member_id, x.fund_id) o where o.amt > 0;
    v_share := greatest(least(cp.claimed_paise - v_done, v_held, v_tot), 0);
    v_held := v_held - v_share;
    return query
      with o as (
        select x.member_id m, x.fund_id f, (sum(x.amount_paise) filter (where x.amount_paise<0 or t.status='verified'))::bigint amt
        from ims.postings x join ims.transactions t on t.id=x.txn_id
        where x.active and x.kind='claim' and x.purchase_id=cp.purchase_id group by x.member_id, x.fund_id
      ), s as (
        select m, f, amt, case when v_tot>0 then (v_share * amt) / v_tot else 0 end base,
               case when v_tot>0 then (v_share * amt) % v_tot else 0 end frac from o where amt > 0
      ), r as (
        select s.*, row_number() over (order by frac desc, coalesce(m,f)) rn, v_share - sum(base) over () leftover from s
      )
      select cp.purchase_id, cp.po_no, r.m, r.f,
             coalesce(mm.full_name, ff.name), r.amt, (r.base + case when r.rn <= r.leftover then 1 else 0 end)::bigint
      from r left join ims.members mm on mm.id=r.m left join ims.funds ff on ff.id=r.f
      order by 5;
  end loop;
end $$;

-- Posts the confirmed distribution as real repayment / fund-restore transactions.
create function ims.confirm_distribution(p jsonb) returns int language plpgsql security definer set search_path = ims, public as
$$
declare v_claim uuid := (p->>'claim_id')::uuid; l jsonb; n int := 0; v_key text := nullif(p->>'idempotency_key',''); v_payer uuid; v_cap bigint; v_done bigint;
begin
  perform ims.need('finance.manage');
  perform pg_advisory_xact_lock(918273);
  select receiver_id into v_payer from ims.transactions where claim_id=v_claim and type='college_receipt' and not reversed and reverses_id is null
    order by occurred_at desc limit 1;
  for l in select * from jsonb_array_elements(p->'lines') loop
    if coalesce((l->>'amount_paise')::bigint,0) = 0 then continue; end if;
    select claimed_paise into v_cap from ims.claim_purchases where claim_id=v_claim and purchase_id=(l->>'purchase_id')::uuid;
    if not found then raise exception 'That purchase is not part of this claim.'; end if;
    perform ims.post_txn(jsonb_build_object(
      'type', case when nullif(l->>'fund_id','') is null then 'repayment' else 'fund_restore' end,
      'source','college', 'claim_id', v_claim, 'purchase_id', l->>'purchase_id', 'sender_id', v_payer,
      'receiver_id', l->>'member_id', 'fund_id', l->>'fund_id', 'amount_paise', l->>'amount_paise',
      'occurred_at', p->>'occurred_at', 'method', p->>'method', 'reference_no', p->>'reference_no', 'is_demo', p->>'is_demo',
      'description', 'College reimbursement distribution',
      'idempotency_key', case when v_key is not null then v_key || ':' || n end));
    select coalesce(-sum(amount_paise),0) into v_done from ims.postings where active and kind='college_cash' and claim_id=v_claim and purchase_id=(l->>'purchase_id')::uuid;
    if v_done > v_cap then raise exception 'Distribution exceeds the amount claimed for that purchase.'; end if;
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Nothing to distribute.'; end if;
  return n;
end $$;
-- ===== 0004_documents_reports.sql =====
---------------------------------------------------------------- documents
create function ims.can_view_document(p_doc uuid) returns boolean language plpgsql stable security definer set search_path = ims, public as
$$
declare d ims.documents%rowtype; v_me uuid := ims.me();
begin
  if ims.is_system() then return true; end if;
  if not ims.is_active() then
    -- former members keep access to their own uploads and payment proofs only
    if v_me is null then return false; end if;
  end if;
  if ims.has_perm('documents.all') then return true; end if;
  select * into d from ims.documents where id=p_doc;
  if not found then return false; end if;
  if d.uploaded_by = v_me then return true; end if;
  if exists (select 1 from ims.document_links l left join ims.transactions t on t.id=l.transaction_id
             where l.document_id=p_doc and (l.member_id=v_me or t.sender_id=v_me or t.receiver_id=v_me)) then return true; end if;
  if not ims.is_active() then return false; end if;
  if d.category in ('datasheet','project','bom','quotation','photo') then return true; end if;
  if d.category = 'payment_proof' then return (select proofs_visible_to_all from ims.settings); end if;
  if d.category = 'invoice' then
    return ims.has_perm('purchases.manage') or exists (
      select 1 from ims.document_links l join ims.purchases po on po.id=l.purchase_id
      where l.document_id=p_doc and (po.requested_by=v_me or po.ordered_by=v_me
        or exists (select 1 from ims.postings x where x.purchase_id=po.id and x.member_id=v_me and x.active)));
  end if;
  return false;
end $$;

create function ims.can_attach(p_entity text, p_id uuid) returns boolean language plpgsql stable security definer set search_path = ims, public as
$$
declare v_me uuid := ims.me();
begin
  if ims.is_system() or ims.has_perm('finance.manage') then return true; end if;
  if p_entity = 'member' and p_id = v_me then return true; end if;
  if not ims.has_perm('self.write') and not ims.has_perm('purchases.manage') then return false; end if;
  return case p_entity
    when 'member' then ims.has_perm('members.manage')
    when 'transaction' then exists (select 1 from ims.transactions where id=p_id and v_me in (sender_id, receiver_id, recorded_by))
    when 'purchase' then ims.has_perm('purchases.manage') or exists (select 1 from ims.purchases where id=p_id and v_me in (requested_by, ordered_by))
                         or exists (select 1 from ims.postings where purchase_id=p_id and member_id=v_me and active)
    when 'project' then ims.has_perm('projects.manage') or exists (select 1 from ims.project_members where project_id=p_id and member_id=v_me)
                         or exists (select 1 from ims.projects where id=p_id and lead_id=v_me)
    when 'component' then ims.has_perm('inventory.manage')
    else false end;
end $$;

-- Registers an uploaded file (the server has already checked type, size and hash) and links it.
create function ims.add_document(p jsonb) returns jsonb language plpgsql security definer set search_path = ims, public as
$$
declare v_entity text := p->>'entity'; v_eid uuid := (p->>'entity_id')::uuid; v_doc uuid; v_new boolean := false;
begin
  if v_entity not in ('member','purchase','transaction','claim','project','component') or not ims.can_attach(v_entity, v_eid) then
    raise exception 'You cannot attach files to this record.' using errcode='42501';
  end if;
  if (p->>'size_bytes')::bigint > (select max_file_mb from ims.settings) * 1048576 then raise exception 'File is larger than the allowed size.'; end if;
  select id into v_doc from ims.documents where sha256 = p->>'sha256' and category = p->>'category';
  if v_doc is null then
    insert into ims.documents(sha256,path,thumb_path,file_name,mime,size_bytes,category,uploaded_by)
    values (p->>'sha256', p->>'path', nullif(p->>'thumb_path',''), p->>'file_name', p->>'mime', (p->>'size_bytes')::bigint, p->>'category', ims.me())
    returning id into v_doc;
    v_new := true;
  end if;
  execute format('insert into ims.document_links(document_id, %I) values ($1,$2) on conflict do nothing', v_entity || '_id') using v_doc, v_eid;
  if v_entity = 'member' and p->>'category' = 'photo' then update ims.members set photo_doc_id = v_doc where id = v_eid; end if;
  if v_entity = 'component' and p->>'category' = 'photo' then update ims.components set photo_doc_id = v_doc where id = v_eid; end if;
  return jsonb_build_object('id', v_doc, 'created', v_new, 'path', (select path from ims.documents where id=v_doc));
end $$;

create function ims.remove_document_link(p_link uuid) returns text language plpgsql security definer set search_path = ims, public as
$$
declare l ims.document_links%rowtype; d ims.documents%rowtype; v_path text;
begin
  select * into l from ims.document_links where id=p_link;
  if not found then raise exception 'Attachment not found.'; end if;
  select * into d from ims.documents where id=l.document_id;
  if not (ims.has_perm('finance.manage') or (d.uploaded_by = ims.me() and ims.is_active())) then
    raise exception 'Only the uploader or a finance officer can remove this file.' using errcode='42501';
  end if;
  if l.transaction_id is not null and exists (select 1 from ims.transactions where id=l.transaction_id and status='verified') then
    raise exception 'Proof on a verified transaction is part of the financial record and cannot be removed.';
  end if;
  delete from ims.document_links where id=p_link;
  if not exists (select 1 from ims.document_links where document_id=d.id) then
    update ims.members set photo_doc_id=null where photo_doc_id=d.id;
    update ims.components set photo_doc_id=null where photo_doc_id=d.id;
    delete from ims.documents where id=d.id;
    v_path := d.path;
  end if;
  return v_path;   -- storage object the server should now delete (or null)
end $$;

---------------------------------------------------------------- reporting
-- Per-purchase aggregates. Totals only, so safe for every active member.
create view ims.purchase_money as
select po.id as purchase_id,
  coalesce(x.paid,0)::bigint as paid_paise,
  coalesce(x.outstanding,0)::bigint as outstanding_paise,
  coalesce(x.returned,0)::bigint as returned_paise,
  coalesce((select sum(cp.claimed_paise) from ims.claim_purchases cp join ims.claims c on c.id=cp.claim_id
            where cp.purchase_id=po.id and c.stage<>'rejected'),0)::bigint as claimed_paise,
  coalesce((select -sum(amount_paise) from ims.postings where active and kind='college_cash' and purchase_id=po.id),0)::bigint as reimbursed_paise,
  exists (select 1 from ims.document_links l join ims.documents d on d.id=l.document_id where l.purchase_id=po.id and d.category='invoice') as has_invoice,
  case when coalesce(x.paid,0) <= 0 then 'unpaid' when x.paid < po.total_paise then 'partial' else 'paid' end as payment_status
from ims.purchases po
left join lateral (
  select sum(amount_paise) filter (where kind='spend') paid, sum(amount_paise) filter (where kind='claim') outstanding,
         sum(amount_paise) filter (where kind='returned') returned
  from ims.postings where active and kind in ('spend','claim','returned') and purchase_id=po.id) x on true
where (select ims.is_active());

create view ims.bom_status with (security_invoker = true) as
with agg as (
  select b.*, coalesce(a.qty,0) as allocated_qty,
    coalesce((select sum(s.qty) from ims.stock_movements s where s.component_id=b.component_id and s.project_id=b.project_id and s.type='stock_out'),0) as consumed_qty,
    coalesce(o.requested,0) as requested_qty, coalesce(o.ordered,0) as ordered_qty, coalesce(o.received,0) as received_qty,
    coalesce(o.incoming,0) as incoming_qty, o.actual_unit_cost_paise
  from ims.bom_entries b
  left join ims.project_allocations a on a.component_id=b.component_id and a.project_id=b.project_id
  left join lateral (
    select sum(i.qty) filter (where p.status in ('requested','awaiting_approval','approved')) requested,
           sum(i.qty) filter (where p.status in ('ordered','shipped','partially_received','delivered')) ordered,
           sum(i.received_qty) received, sum(i.qty - i.stocked_qty) incoming,
           round(sum(i.qty * i.unit_price_paise) / nullif(sum(i.qty),0))::bigint actual_unit_cost_paise
    from ims.purchase_items i join ims.purchases p on p.id=i.purchase_id
    where i.bom_entry_id=b.id and p.status<>'cancelled') o on true
), need as (
  select agg.*, greatest(required_qty - allocated_qty - consumed_qty - incoming_qty, 0) as need_qty from agg
)
select n.*, c.part_id, c.name as component_name, c.specs, c.category, c.unit, c.qty_available,
  -- unallocated stock is shared out once, highest priority line first
  greatest(n.need_qty - greatest(c.qty_available - coalesce(sum(n.need_qty) over (
      partition by n.component_id order by n.priority, n.created_at, n.id rows between unbounded preceding and 1 preceding), 0), 0), 0) as shortage_qty,
  least(1, (n.allocated_qty + n.consumed_qty) / n.required_qty) as fulfilment
from need n join ims.components c on c.id=n.component_id;

create function ims.member_totals(p_member uuid default null)
returns table (member_id uuid, contributed bigint, returned bigint, outstanding bigint, unverified bigint, deposit bigint, pending_contribution bigint)
language plpgsql stable security definer set search_path = ims, public as
$$
#variable_conflict use_column
declare v_all boolean; v_me uuid := ims.me();
begin
  v_all := ims.is_system() or ims.has_perm('finance.view') or (ims.is_active() and (select member_totals_visible from ims.settings));
  return query
  select m.id,
    coalesce(x.contributed,0)::bigint, coalesce(x.returned,0)::bigint, coalesce(x.outstanding,0)::bigint,
    coalesce((select sum(amount_paise) from ims.transactions t where t.sender_id=m.id and t.status='pending'),0)::bigint,
    coalesce(x.deposit,0)::bigint,
    case when m.status='active' then coalesce((
      select sum(greatest(coalesce(ft.target_paise, f.contribution_paise) - coalesce((select sum(amount_paise) from ims.postings d
                 where d.active and d.kind='deposit' and d.fund_id=f.id and d.member_id=m.id),0), 0))
      from ims.funds f left join ims.fund_targets ft on ft.fund_id=f.id and ft.member_id=m.id where f.is_active),0) else 0 end::bigint
  from ims.members m
  left join lateral (
    select sum(amount_paise) filter (where kind='contrib') contributed, sum(amount_paise) filter (where kind='returned') returned,
           sum(amount_paise) filter (where kind='claim') outstanding, sum(amount_paise) filter (where kind='deposit') deposit
    from ims.postings p where p.active and p.kind in ('contrib','returned','claim','deposit') and p.member_id=m.id) x on true
  where (p_member is null or m.id=p_member) and (v_all or m.id=v_me);
end $$;

create function ims.fund_totals()
returns table (fund_id uuid, name text, contribution bigint, target bigint, collected bigint, balance bigint, spent bigint, reimbursed bigint, pending bigint, awaiting_restore bigint)
language sql stable security definer set search_path = ims, public as
$$
  with t as (
    select f.id, m.id as mid, coalesce(ft.target_paise, f.contribution_paise) as target,
      coalesce((select sum(amount_paise) from ims.postings where active and kind='deposit' and fund_id=f.id and member_id=m.id),0) as dep
    from ims.funds f cross join ims.members m
    left join ims.fund_targets ft on ft.fund_id=f.id and ft.member_id=m.id
    where m.status='active'
  )
  select f.id, f.name, f.contribution_paise,
    coalesce((select sum(target) from t where t.id=f.id),0)::bigint,
    coalesce((select sum(amount_paise) from ims.postings where active and kind='deposit' and fund_id=f.id),0)::bigint,
    coalesce((select sum(amount_paise) from ims.postings where active and kind='fund_cash' and fund_id=f.id),0)::bigint,
    coalesce((select -sum(p.amount_paise) from ims.postings p join ims.transactions x on x.id=p.txn_id
              where p.active and p.kind='fund_cash' and p.fund_id=f.id and x.type='fund_purchase'),0)::bigint,
    coalesce((select sum(p.amount_paise) from ims.postings p join ims.transactions x on x.id=p.txn_id
              where p.active and p.kind='fund_cash' and p.fund_id=f.id and x.type='fund_restore'),0)::bigint,
    coalesce((select sum(greatest(target-dep,0)) from t where t.id=f.id),0)::bigint,
    coalesce((select sum(amount_paise) from ims.postings where active and kind='claim' and fund_id=f.id),0)::bigint
  from ims.funds f where f.is_active and ims.is_active() order by f.name $$;

-- Fund movements without bank references or proofs, so members can see where the common money went.
create function ims.fund_history(p_fund uuid, p_limit int default 25, p_offset int default 0)
returns table (txn_id uuid, txn_no text, occurred_at timestamptz, type text, member text, po_no text, amount bigint, status text, total bigint)
language sql stable security definer set search_path = ims, public as
$$
  select t.id, t.txn_no, t.occurred_at, t.type, coalesce(s.full_name, r.full_name), po.po_no, p.amount_paise, t.status, count(*) over()
  from ims.postings p join ims.transactions t on t.id=p.txn_id
  left join ims.members s on s.id=t.sender_id and t.type='fund_deposit'
  left join ims.members r on r.id=t.receiver_id and t.type in ('fund_withdrawal','repayment')
  left join ims.purchases po on po.id=t.purchase_id
  where p.active and p.kind='fund_cash' and p.fund_id=p_fund and (select ims.is_active())
    and ((select ims.has_perm('finance.view')) or (select member_totals_visible from ims.settings) or coalesce(t.sender_id, t.receiver_id)=(select ims.me()))
  order by t.occurred_at desc, t.id limit least(p_limit, 200) offset p_offset $$;

-- Deposits per member. A screen must never add up only the rows a viewer may read and present that as
-- everyone's total, so this returns correct figures, or no row at all for members the viewer may not see.
create function ims.fund_deposits(p_fund uuid)
returns table (member_id uuid, full_name text, target_paise bigint, target bigint, deposit bigint)
language sql stable security definer set search_path = ims, public as
$$
  select m.id, m.full_name, t.target_paise, coalesce(t.target_paise, f.contribution_paise),
    coalesce((select sum(p.amount_paise) from ims.postings p where p.active and p.kind='deposit' and p.fund_id=f.id and p.member_id=m.id), 0)::bigint
  from ims.members m cross join ims.funds f left join ims.fund_targets t on t.fund_id=f.id and t.member_id=m.id
  where f.id=p_fund and m.status='active' and (select ims.is_active())
    and ((select ims.has_perm('finance.view')) or (select member_totals_visible from ims.settings) or m.id=(select ims.me()))
  order by m.full_name limit 1000 $$;

create function ims.purchase_contributors(p_po uuid)
returns table (member_id uuid, fund_id uuid, holder text, contributed bigint, returned bigint, outstanding bigint)
language plpgsql stable security definer set search_path = ims, public as
$$
#variable_conflict use_column
declare v_all boolean; v_me uuid := ims.me();
begin
  v_all := ims.is_system() or ims.has_perm('finance.view') or (ims.is_active() and (select member_totals_visible from ims.settings));
  return query
  select p.member_id, p.fund_id, coalesce(m.full_name, f.name),
    coalesce(sum(p.amount_paise) filter (where p.kind='contrib' or (p.kind='claim' and p.fund_id is not null and t.type in ('fund_purchase','supplier_refund','repayment'))),0)::bigint,
    coalesce(sum(p.amount_paise) filter (where p.kind='returned' or (p.kind='fund_cash' and t.type='fund_restore')),0)::bigint,
    coalesce(sum(p.amount_paise) filter (where p.kind='claim'),0)::bigint
  from ims.postings p join ims.transactions t on t.id=p.txn_id
  left join ims.members m on m.id=p.member_id left join ims.funds f on f.id=p.fund_id
  where p.active and p.purchase_id=p_po and p.kind in ('contrib','claim','returned','fund_cash')
    and num_nonnulls(p.member_id,p.fund_id)=1 and (v_all or p.member_id=v_me)
  group by p.member_id, p.fund_id, m.full_name, f.name order by 4 desc;
end $$;

create function ims.dashboard() returns jsonb language plpgsql stable security definer set search_path = ims, public as
$$
declare r jsonb;
begin
  if not (ims.is_active() and (ims.has_perm('self.write') or ims.has_perm('finance.view'))) and not ims.is_system() then
    raise exception 'Your account is not active.' using errcode='42501';
  end if;
  with cl as (
    select c.id, c.stage, c.approved_paise, s.claimed, s.received, s.held from ims.claims c cross join lateral ims.claim_stats(c.id) s where c.stage<>'rejected'
  ), sp as (
    select p.amount_paise, p.purchase_id, t.occurred_at from ims.postings p join ims.transactions t on t.id=p.txn_id where p.active and p.kind='spend'
  ), spent as (
    select coalesce(sum(amount_paise),0) as v from ims.postings where active and kind='spend'
  )
  select jsonb_build_object(
    'expenditure', (select v from spent),
    'advances', coalesce((select sum(amount_paise) from ims.postings where active and kind='contrib'),0),
    'college_received', coalesce((select sum(received) from cl),0),
    'college_pending', coalesce((select sum(coalesce(approved_paise,claimed)-received) from cl where stage in ('submitted','under_review','approved','partially_received')),0),
    'unclaimed', greatest((select v from spent) - coalesce((select sum(claimed) from cl),0), 0),
    'college_held', coalesce((select sum(held) from cl),0),
    'owed_members', coalesce((select sum(amount_paise) from ims.postings where active and kind='claim' and member_id is not null),0),
    'owed_fund', coalesce((select sum(amount_paise) from ims.postings where active and kind='claim' and fund_id is not null),0),
    'fund_balance', coalesce((select sum(amount_paise) from ims.postings where active and kind='fund_cash'),0),
    'items', (select count(*) from ims.components),
    'low_stock', (select count(*) from ims.components where qty_available < min_stock),
    'pending_pos', (select count(*) from ims.purchases where status not in ('delivered','cancelled')),
    'pending_txns', (select count(*) from ims.transactions where status='pending'),
    'missing_invoices', (select count(*) from ims.purchases po
        where po.status<>'cancelled' and not po.invoice_not_required
          and not exists (select 1 from ims.document_links l join ims.documents doc on doc.id=l.document_id where l.purchase_id=po.id and doc.category='invoice')
          and (po.status in ('ordered','shipped','partially_received','delivered')
               or (select sum(amount_paise) from ims.postings where active and kind='spend' and purchase_id=po.id) > 0)),
    'monthly', (select coalesce(jsonb_agg(jsonb_build_object('label', to_char(g.mon,'Mon YY'), 'value', coalesce(d.v,0)) order by g.mon),'[]')
        from generate_series(date_trunc('month', now() at time zone 'Asia/Kolkata') - interval '11 months',
                             date_trunc('month', now() at time zone 'Asia/Kolkata'), interval '1 month') g(mon)
        left join (select date_trunc('month', sp.occurred_at at time zone 'Asia/Kolkata') mon, sum(amount_paise) v from sp group by 1) d on d.mon = g.mon),
    'by_member', (select coalesce(jsonb_agg(x),'[]') from (
        select m.full_name label, t.contributed value from ims.member_totals() t join ims.members m on m.id=t.member_id
        where t.contributed<>0 order by t.contributed desc limit 12) x),
    'by_project', (select coalesce(jsonb_agg(x),'[]') from (
        select coalesce(pr.name,'No project') label, sum(sp.amount_paise) value from sp join ims.purchases po on po.id=sp.purchase_id
        left join ims.projects pr on pr.id=po.project_id group by 1 order by 2 desc limit 10) x),
    'reimbursement', (select jsonb_build_object('claimed', coalesce(sum(claimed),0), 'approved', coalesce(sum(approved_paise),0),
        'received', coalesce(sum(received),0), 'distributed', coalesce(sum(received-held),0)) from cl)
  ) into r;
  return r;
end $$;

create function ims.recent_activity(p_limit int default 10)
returns table (at timestamptz, actor text, action text, entity text, entity_id text, label text)
language sql stable security definer set search_path = ims, public as
$$ select a.at, coalesce(m.full_name,'System'), a.action, a.entity, a.entity_id, a.label
   from ims.audit_log a left join ims.members m on m.id=a.actor_id
   where (select ims.is_active()) and ((select ims.has_perm('audit.view')) or a.actor_id=(select ims.me())
         or a.entity in ('purchases','components','bom_entries','projects','stock_movements'))
     -- one upload writes a file row and a link row; show it once (the activity log keeps both)
     and not (a.entity='document_links' and exists (select 1 from ims.audit_log f where f.id=a.id-1 and f.entity='documents' and f.at=a.at))
   order by a.id desc limit least(p_limit,50) $$;

-- Totals per financial or academic year (by Indian date). Amounts still owed carry forward from year to year.
create function ims.year_report(p_start_month int) returns table (
  yr int, spent bigint, member_money bigint, from_college bigint, repaid bigint, fund_deposits bigint, owed_members bigint, owed_fund bigint)
language plpgsql stable security definer set search_path = ims, public set jit = off as
$$
#variable_conflict use_column
begin
  perform ims.need('finance.view');
  if p_start_month is null or p_start_month not between 1 and 12 then raise exception 'Invalid starting month.'; end if;
  return query
  with entry as (
    select extract(year from (t.occurred_at at time zone 'Asia/Kolkata') - make_interval(months => p_start_month - 1))::int as y,
      p.kind, p.member_id, p.fund_id, p.amount_paise, t.type
    from ims.postings p join ims.transactions t on t.id = p.txn_id where p.active
  ), total as (
    select y,
      coalesce(sum(amount_paise) filter (where kind='spend'),0) as a,
      coalesce(sum(amount_paise) filter (where kind='contrib' and member_id is not null),0) as b,
      coalesce(sum(amount_paise) filter (where kind='college_cash' and type='college_receipt'),0) as c,
      coalesce(sum(amount_paise) filter (where kind='returned'),0) as d,
      coalesce(sum(amount_paise) filter (where kind='deposit'),0) as e,
      coalesce(sum(amount_paise) filter (where kind='claim' and member_id is not null),0) as om,
      coalesce(sum(amount_paise) filter (where kind='claim' and fund_id is not null),0) as of_
    from entry group by y
  )
  select y, a::bigint, b::bigint, c::bigint, d::bigint, e::bigint,
    (sum(om) over (order by y))::bigint, (sum(of_) over (order by y))::bigint
  from total order by y desc;
end $$;

create function ims.reconcile() returns table (check_name text, problems bigint)
language plpgsql stable security definer set search_path = ims, public as
$$ begin
  perform ims.need('finance.view');
  return query
  select 'Purchases paid above their total', count(*) from ims.purchases po
    where (select coalesce(sum(amount_paise),0) from ims.postings where active and kind='spend' and purchase_id=po.id) > po.total_paise
  union all select 'Negative outstanding balances', count(*) from (
    select 1 from ims.postings where active and kind='claim' group by member_id, fund_id, purchase_id having sum(amount_paise) < 0) a
  union all select 'Funds with negative cash', count(*) from (
    select 1 from ims.postings where active and kind='fund_cash' group by fund_id having sum(amount_paise) < 0) b
  union all select 'Reimbursed more than was claimed', count(*) from (
    select x.claim_id, x.purchase_id from ims.postings x join ims.claim_purchases cp on cp.claim_id=x.claim_id and cp.purchase_id=x.purchase_id
    where x.active and x.kind='college_cash' group by x.claim_id, x.purchase_id, cp.claimed_paise having -sum(x.amount_paise) > cp.claimed_paise) c
  union all select 'Rejected entries still counted', count(*) from ims.postings x join ims.transactions t on t.id=x.txn_id where x.active and t.status='rejected'
  union all select 'Parts whose allocations do not add up', count(*) from ims.components k
    where k.qty_allocated <> (select coalesce(sum(qty),0) from ims.project_allocations where component_id=k.id)
  union all select 'Transactions awaiting verification', count(*) from ims.transactions where status='pending';
end $$;
-- ===== 0005_security.sql =====
---------------------------------------------------------------- audit trail (append only)
create function ims.audit() returns trigger language plpgsql security definer set search_path = ims, public as
$$
declare o jsonb; n jsonb; r jsonb; v_old jsonb; v_new jsonb; v_label text;
begin
  o := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r := coalesce(n, o);
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(key, o->key), jsonb_object_agg(key, value) into v_old, v_new
      from jsonb_each(n) where value is distinct from o->key and key not in ('updated_at','qty_available');
    if v_new is null then return null; end if;
  else v_old := o; v_new := n;
  end if;
  v_label := coalesce(r->>'po_no', r->>'txn_no', r->>'claim_no', r->>'part_id', r->>'code', r->>'file_name', r->>'full_name', r->>'name', r->>'org_name');
  if tg_table_name in ('bom_entries','stock_movements') then
    select part_id || ' ' || name into v_label from ims.components where id = (r->>'component_id')::uuid;
  elsif tg_table_name in ('member_roles','member_private','member_teams') then
    select full_name into v_label from ims.members where id = (r->>'member_id')::uuid;
  elsif tg_table_name in ('purchase_items','claim_purchases') then
    select po_no into v_label from ims.purchases where id = (r->>'purchase_id')::uuid;
  end if;
  insert into ims.audit_log(actor_id, action, entity, entity_id, label, old_values, new_values)
  values (ims.me(), lower(tg_op), tg_table_name, coalesce(r->>'id', r->>'member_id', r->>'purchase_id'), v_label, v_old - 'logo_data', v_new - 'logo_data');
  return null;
end $$;

do $$ declare t text; begin
  foreach t in array array['settings','members','member_private','member_roles','member_teams','roles','approval_rules','lookups','suppliers','projects',
    'project_members','components','bom_entries','purchases','purchase_items','funds','fund_targets','claims','claim_purchases','transactions',
    'stock_movements','documents','document_links'] loop
    execute format('create trigger audit after insert or update or delete on ims.%I for each row execute function ims.audit()', t);
  end loop;
end $$;

create function ims.audit_immutable() returns trigger language plpgsql as
$$ begin
  if coalesce(current_setting('ims.purging', true),'') = 'on' then return coalesce(old, new); end if;
  raise exception 'The activity log cannot be changed.';
end $$;
create trigger audit_immutable before update or delete on ims.audit_log for each row execute function ims.audit_immutable();

-- New members start as General Member.
create function ims.default_role() returns trigger language plpgsql security definer set search_path = ims, public as
$$ begin
  insert into ims.member_roles select new.id, id from ims.roles where name = 'General Member';
  return new;
end $$;
create trigger default_role after insert on ims.members for each row execute function ims.default_role();

create function ims.is_elevated(p_member uuid) returns boolean language sql stable security definer set search_path = ims, public as
$$ select exists (select 1 from ims.member_roles mr join ims.roles r on r.id=mr.role_id
     where mr.member_id=p_member and not (r.permissions <@ array['self.write'])) $$;

-- Someone who only manages the member list must not be able to take over a privileged account.
create function ims.link_login(p_member uuid, p_user uuid) returns void language plpgsql security definer set search_path = ims, public as
$$ begin
  perform ims.need('members.manage');
  if ims.is_elevated(p_member) then perform ims.need('roles.manage'); end if;
  update ims.members set auth_user_id = p_user where id = p_member and auth_user_id is null;
  if not found then raise exception 'This member already has a login.'; end if;
end $$;

create function ims.protect_privileged() returns trigger language plpgsql security definer set search_path = ims, public as
$$ begin
  if new.status is distinct from old.status and ims.is_elevated(old.id) and not (ims.is_system() or ims.has_perm('roles.manage')) then
    raise exception 'Only an administrator can change the status of a member who holds a privileged role.' using errcode='42501';
  end if;
  return new;
end $$;
create trigger protect_privileged before update on ims.members for each row execute function ims.protect_privileged();

-- Never leave the club without an active administrator.
create function ims.keep_an_admin() returns trigger language plpgsql security definer set search_path = ims, public as
$$ begin
  if not ims.is_system() and coalesce(current_setting('ims.purging', true),'') <> 'on' and not exists (
      select 1 from ims.members m join ims.member_roles mr on mr.member_id=m.id join ims.roles r on r.id=mr.role_id
      where m.status='active' and '*' = any(r.permissions) and m.auth_user_id is not null) then
    raise exception 'At least one active administrator with a login is required.';
  end if;
  return null;
end $$;
create constraint trigger keep_admin_roles after delete or update on ims.member_roles deferrable initially deferred for each row execute function ims.keep_an_admin();
create constraint trigger keep_admin_members after update of status, auth_user_id on ims.members deferrable initially deferred for each row execute function ims.keep_an_admin();

-- Run once from the SQL editor after creating your own login in Supabase Auth.
create function ims.bootstrap_admin(p_email text, p_name text) returns text language plpgsql security definer set search_path = ims, public as
$$
declare v_uid uuid; v_m uuid;
begin
  if not ims.is_system() then raise exception 'Run this from the SQL editor only.'; end if;
  select id into v_uid from auth.users where lower(email)=lower(p_email);
  if v_uid is null then raise exception 'No login with that email. Create it under Authentication > Users first.'; end if;
  select id into v_m from ims.members where auth_user_id=v_uid;
  if v_m is null then
    insert into ims.members(full_name, auth_user_id, club_title, joined_on) values (p_name, v_uid, 'Club Lead', current_date) returning id into v_m;
    insert into ims.member_private(member_id, email) values (v_m, lower(p_email));
  end if;
  insert into ims.member_roles select v_m, id from ims.roles where name='Administrator' on conflict do nothing;
  return 'Administrator ready: ' || p_name;
end $$;

---------------------------------------------------------------- defaults
insert into ims.roles(name, permissions, is_system) values
  ('Administrator', '{*}', true),
  ('Treasurer', '{finance.view,finance.manage,documents.all,audit.view,purchases.approve,self.write}', true),
  ('Procurement Manager', '{purchases.manage,self.write}', true),
  ('Inventory Manager', '{inventory.manage,bom.edit,self.write}', true),
  ('General Member', '{self.write}', true),
  ('Project Lead', '{projects.manage,bom.edit,self.write}', false),
  ('Auditor', '{finance.view,documents.all,audit.view}', false),
  ('Faculty Coordinator', '{finance.view,audit.view}', false);
insert into ims.approval_rules select id, 500000 from ims.roles where name = 'Treasurer';
insert into ims.lookups(kind, name)
  select 'department', unnest(array['Mechanical','Electronics','Electrical','Software','Research and Development','Finance','Procurement','Operations'])
  union all select 'component_category', unnest(array['Motors','Bearings','Fasteners','Gears','Shafts','Couplers','Aluminium profiles','Sensors','Microcontrollers','Motor drivers','Batteries','Tools','Raw materials','Miscellaneous'])
  union all select 'subsystem', unnest(array['Mechanical','Electronics','Electrical','Control System','Fabrication','Miscellaneous'])
  union all select 'project_category', unnest(array['Competition','Research','Internal','Workshop'])
  union all select 'location', unnest(array['Rack A','Shelf 02','Drawer 04','Box MEC-01'])
  union all select 'unit', unnest(array['pcs','set','m','kg','roll','pack'])
  union all select 'batch', unnest(array['2023-27','2024-28','2025-29','2026-30'])
  union all select 'payment_method', unnest(array['UPI','Cash','Bank transfer','Card','Cash on delivery']);
insert into ims.funds(name, contribution_paise) values ('Common Revolving Fund', 100000);

---------------------------------------------------------------- row level security
-- Schema "ims" is not exposed through the Supabase REST API. RLS below is a second line of defence:
-- the app always queries as role "authenticated" with the signed-in user's id.
revoke all on schema ims from public;
grant usage on schema ims to authenticated;
revoke all on all tables in schema ims from public;
revoke all on all functions in schema ims from public;

do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname='ims' loop
    execute format('alter table ims.%I enable row level security', t);
  end loop;
  foreach t in array array['settings','lookups','roles','approval_rules','suppliers','projects','project_members','components','project_allocations',
    'tool_loans','bom_entries','stock_movements','purchases','purchase_items','claims','claim_purchases','funds','fund_targets','member_teams','member_roles'] loop
    execute format('create policy read_active on ims.%I for select to authenticated using ((select ims.is_active()))', t);
    execute format('grant select on ims.%I to authenticated', t);
  end loop;
end $$;

grant select on ims.members, ims.member_private, ims.transactions, ims.postings, ims.documents, ims.document_links, ims.audit_log,
  ims.purchase_money, ims.bom_status to authenticated;

create policy read on ims.members for select to authenticated using ((select ims.is_active()) or auth_user_id = auth.uid());
create policy read on ims.member_private for select to authenticated using
  (member_id = (select ims.me()) or (select ims.has_perm('members.manage')) or (select ims.has_perm('finance.view')));
create policy read on ims.transactions for select to authenticated using
  ((select ims.has_perm('finance.view')) or sender_id = (select ims.me()) or receiver_id = (select ims.me()) or recorded_by = (select ims.me()));
create policy read on ims.postings for select to authenticated using ((select ims.has_perm('finance.view')) or member_id = (select ims.me()));
-- the first test is evaluated once per query and spares finance officers a check on every file
create policy read on ims.documents for select to authenticated using ((select ims.has_perm('documents.all')) or ims.can_view_document(id));
create policy read on ims.document_links for select to authenticated using ((select ims.has_perm('documents.all')) or ims.can_view_document(document_id));
create policy read on ims.audit_log for select to authenticated using ((select ims.has_perm('audit.view')));

-- Simple reference data may be written directly, only by the right role.
do $$ declare r record; begin
  for r in select * from (values
    ('members','members.manage'), ('member_private','members.manage'), ('member_teams','members.manage'),
    ('member_roles','roles.manage'), ('roles','roles.manage'), ('approval_rules','roles.manage'),
    ('settings','settings.manage'), ('lookups','settings.manage'), ('suppliers','purchases.manage'),
    ('projects','projects.manage'), ('project_members','projects.manage'), ('funds','finance.manage'), ('fund_targets','finance.manage'),
    ('components','inventory.manage'), ('bom_entries','bom.edit')) as v(tbl, perm) loop
    execute format('create policy write_ins on ims.%I for insert to authenticated with check ((select ims.has_perm(%L)))', r.tbl, r.perm);
    execute format('create policy write_upd on ims.%I for update to authenticated using ((select ims.has_perm(%L))) with check ((select ims.has_perm(%L)))', r.tbl, r.perm, r.perm);
    execute format('create policy write_del on ims.%I for delete to authenticated using ((select ims.has_perm(%L)))', r.tbl, r.perm);
  end loop;
end $$;

-- Project members and leads may maintain their own project's BOM; leads may edit their project.
create policy own_bom_upd on ims.bom_entries for update to authenticated using ((select ims.has_perm('self.write')) and exists (
  select 1 from ims.projects p where p.id = project_id and (p.lead_id = (select ims.me())
    or exists (select 1 from ims.project_members pm where pm.project_id = p.id and pm.member_id = (select ims.me())))));
create policy own_bom_del on ims.bom_entries for delete to authenticated using ((select ims.has_perm('self.write')) and exists (
  select 1 from ims.projects p where p.id = project_id and p.lead_id = (select ims.me())));
create policy lead_upd on ims.projects for update to authenticated using ((select ims.is_active()) and lead_id = (select ims.me()));

grant insert, update, delete on ims.member_teams, ims.member_roles, ims.roles, ims.approval_rules, ims.lookups, ims.project_members, ims.fund_targets to authenticated;
grant insert, update on ims.member_private, ims.suppliers, ims.projects, ims.funds to authenticated;
-- auth_user_id (which login owns a member) can only change through ims.link_login().
grant insert (full_name, department_id, year_of_study, club_title, batch, joined_on, status),
      update (full_name, department_id, year_of_study, club_title, batch, joined_on, status) on ims.members to authenticated;
-- demo_mode is deliberately excluded, so real data can never be re-labelled as demo and purged.
grant update (org_name, logo_text, logo_data, po_prefix, max_file_mb, proofs_visible_to_all, member_totals_visible, fy_start_month, ay_start_month) on ims.settings to authenticated;
grant update, delete on ims.bom_entries to authenticated;
-- Stock quantities are deliberately not writable: they change only through movements.
grant insert (name, category, specs, unit, unit_cost_paise, location, supplier_id, min_stock, is_tool, notes, part_id),
      update (name, category, specs, unit, unit_cost_paise, location, supplier_id, min_stock, is_tool, notes) on ims.components to authenticated;
grant usage on sequence ims.member_seq, ims.project_seq, ims.part_seq to authenticated;

-- Only these functions can be called by signed-in users (each checks permissions itself).
grant execute on function
  ims.me(), ims.is_system(), ims.has_perm(text), ims.is_active(), ims.can_view_document(uuid), ims.can_attach(text,uuid), ims.can_approve(bigint),
  ims.claim_stats(uuid), ims.post_txn(jsonb), ims.post_many(jsonb), ims.verify_txn(uuid), ims.reject_txn(uuid,text), ims.reverse_txn(uuid,text),
  ims.save_purchase(jsonb), ims.set_purchase_status(uuid,text), ims.receive_items(uuid,jsonb,date), ims.stock_item(uuid,numeric,uuid,boolean),
  ims.move_stock(jsonb), ims.add_bom_entry(jsonb), ims.save_claim(jsonb), ims.set_claim_stage(jsonb), ims.suggest_distribution(uuid),
  ims.confirm_distribution(jsonb), ims.add_document(jsonb), ims.remove_document_link(uuid), ims.member_totals(uuid), ims.fund_totals(),
  ims.purchase_contributors(uuid), ims.dashboard(), ims.recent_activity(int), ims.reconcile(), ims.year_report(int), ims.link_login(uuid,uuid), ims.is_elevated(uuid), ims.fund_history(uuid,int,int), ims.fund_deposits(uuid)
to authenticated;

---------------------------------------------------------------- file storage
-- A private bucket with no user policies: files are reachable only through short-lived
-- links that the server issues after checking ims.can_view_document().
insert into storage.buckets (id, name, public) values ('attachments', 'attachments', false) on conflict (id) do nothing;
-- ===== 0006_demo.sql =====
-- Fictional demonstration data, created through the same functions real use goes through.
create function ims.load_demo_data() returns void language plpgsql security definer set search_path = ims, public as
$$
declare
  m uuid[] := '{}'; v uuid; i int; nm text; fund uuid;
  names text[] := array['Aarav Sharma','Diya Nair','Kabir Mehta','Isha Reddy','Rohan Iyer','Ananya Das','Vivaan Kulkarni','Meera Joshi','Arjun Bose','Sara Thomas'];
  depts text[] := array['Mechanical','Finance','Procurement','Electronics','Software','Electrical','Mechanical','Electronics','Research and Development','Operations'];
  s_robu uuid; s_craze uuid; s_dna uuid; s_local uuid;
  p_lf uuid; p_arm uuid; p_bot uuid;
  c_motor uuid; c_driver uuid; c_nano uuid; c_ir uuid; c_screw uuid; c_bearing uuid; c_alu uuid; c_lipo uuid; c_iron uuid; c_meter uuid; c_servo uuid;
  b_motor uuid; b_driver uuid; b_nano uuid; b_ir uuid; b_servo uuid; b_bot_motor uuid; b_lipo uuid;
  po1 uuid; po2 uuid; po3 uuid; po4 uuid; po6 uuid; rc1 uuid; rc2 uuid;
  today date := (now() at time zone 'Asia/Kolkata')::date;

  lines jsonb;
begin
  perform ims.need('settings.manage');
  if exists (select 1 from ims.transactions) or exists (select 1 from ims.purchases) or exists (select 1 from ims.components) then
    raise exception 'Demo data can only be loaded into an empty system.';
  end if;
  update ims.settings set demo_mode = true;
  select id into fund from ims.funds order by name limit 1;

  for i in 1..10 loop
    insert into ims.members(full_name, department_id, year_of_study, club_title, batch, joined_on, is_demo)
    values (names[i], (select id from ims.lookups where kind='department' and name=depts[i]), 1 + (i % 4),
            (array['Club Lead','Treasurer','Procurement Manager','Inventory Manager','Member','Member','Member','Member','Member','Member'])[i],
            (array['2023-27','2024-28','2025-29','2026-30'])[1 + (i % 4)], today - 400 + i*10, true) returning id into v;
    m := m || v;
    insert into ims.member_private values (v, 'demo.' || lower(split_part(names[i],' ',1)) || '@example.com', '+91 00000 000' || lpad(i::text,2,'0'), 'DEMO-' || lpad(i::text,3,'0'));
  end loop;
  insert into ims.member_roles select m[1], id from ims.roles where name='Project Lead' on conflict do nothing;
  insert into ims.member_roles select m[2], id from ims.roles where name='Treasurer' on conflict do nothing;
  insert into ims.member_roles select m[3], id from ims.roles where name='Procurement Manager' on conflict do nothing;
  insert into ims.member_roles select m[4], id from ims.roles where name='Inventory Manager' on conflict do nothing;

  insert into ims.suppliers(name, website) values ('Robu.in','https://robu.in'), ('Robocraze','https://robocraze.com'), ('RoboticsDNA','https://roboticsdna.in') on conflict (name) do nothing;
  insert into ims.suppliers(name, is_demo) values ('Local Hardware Shop (demo)', true) on conflict (name) do nothing;
  select id into s_robu from ims.suppliers where name='Robu.in';
  select id into s_craze from ims.suppliers where name='Robocraze';
  select id into s_dna from ims.suppliers where name='RoboticsDNA';
  select id into s_local from ims.suppliers where name='Local Hardware Shop (demo)';

  insert into ims.projects(name, description, category, lead_id, start_date, deadline, budget_paise, is_demo)
    values ('Line Follower (demo)','Autonomous line-following robot','Competition', m[1], today-90, today+45, 1500000, true) returning id into p_lf;
  insert into ims.projects(name, description, category, lead_id, start_date, deadline, budget_paise, is_demo)
    values ('Robotic Arm (demo)','6-DOF desktop arm','Research', m[5], today-60, today+120, 2500000, true) returning id into p_arm;
  insert into ims.projects(name, description, category, lead_id, start_date, deadline, budget_paise, is_demo)
    values ('Combat Bot (demo)','15 kg class combat robot','Competition', m[7], today-30, today+90, 4000000, true) returning id into p_bot;
  insert into ims.project_members values (p_lf,m[1]),(p_lf,m[2]),(p_lf,m[6]),(p_arm,m[5]),(p_arm,m[8]),(p_bot,m[7]),(p_bot,m[9]),(p_bot,m[10]);

  insert into ims.components(name,category,specs,unit_cost_paise,location,min_stock,is_demo) values ('N20 gear motor','Motors','12 V 300 RPM',22000,'Drawer 04',4,true) returning id into c_motor;
  insert into ims.components(name,category,specs,unit_cost_paise,location,min_stock,is_demo) values ('L298N motor driver','Motor drivers','Dual H-bridge',14000,'Drawer 04',2,true) returning id into c_driver;
  insert into ims.components(name,category,specs,unit_cost_paise,location,min_stock,is_demo) values ('Arduino Nano','Microcontrollers','ATmega328P',35000,'Box MEC-01',2,true) returning id into c_nano;
  insert into ims.components(name,category,specs,unit_cost_paise,location,min_stock,is_demo) values ('IR sensor array','Sensors','8 channel',42000,'Shelf 02',1,true) returning id into c_ir;
  insert into ims.components(name,category,specs,unit_cost_paise,location,min_stock,is_demo) values ('M3 x 10 screws','Fasteners','Socket head',200,'Rack A',100,true) returning id into c_screw;
  insert into ims.components(name,category,specs,unit_cost_paise,location,min_stock,is_demo) values ('608ZZ bearing','Bearings','8x22x7 mm',3500,'Rack A',10,true) returning id into c_bearing;
  insert into ims.components(name,category,specs,unit,unit_cost_paise,location,min_stock,is_demo) values ('2020 aluminium profile','Aluminium profiles','V-slot','m',28000,'Rack A',2,true) returning id into c_alu;
  insert into ims.components(name,category,specs,unit_cost_paise,location,min_stock,is_demo) values ('3S LiPo battery','Batteries','2200 mAh',165000,'Shelf 02',2,true) returning id into c_lipo;
  insert into ims.components(name,category,specs,unit_cost_paise,location,is_tool,is_demo) values ('Soldering iron','Tools','60 W',85000,'Shelf 02',true,true) returning id into c_iron;
  insert into ims.components(name,category,specs,unit_cost_paise,location,is_tool,is_demo) values ('Digital multimeter','Tools','Auto ranging',120000,'Shelf 02',true,true) returning id into c_meter;
  insert into ims.components(name,category,specs,unit_cost_paise,location,min_stock,is_demo) values ('MG996R servo','Motors','Metal gear',38000,'Drawer 04',2,true) returning id into c_servo;

  perform ims.move_stock(jsonb_build_object('component_id',x.c,'type','stock_in','qty',x.q,'note','Opening balance'))
    from (values (c_motor,6),(c_driver,2),(c_nano,5),(c_ir,1),(c_screw,200),(c_bearing,8),(c_alu,5),(c_lipo,1),(c_iron,2),(c_meter,2)) x(c,q);

  b_motor := ims.add_bom_entry(jsonb_build_object('project_id',p_lf,'component_id',c_motor,'subsystem','Mechanical','required_qty',4,'est_unit_cost_paise',22000,'priority',1,'supplier_id',s_robu));
  b_driver := ims.add_bom_entry(jsonb_build_object('project_id',p_lf,'component_id',c_driver,'subsystem','Electronics','required_qty',2,'est_unit_cost_paise',14000,'supplier_id',s_robu));
  b_nano := ims.add_bom_entry(jsonb_build_object('project_id',p_lf,'component_id',c_nano,'subsystem','Control System','required_qty',1,'est_unit_cost_paise',35000));
  b_ir := ims.add_bom_entry(jsonb_build_object('project_id',p_lf,'component_id',c_ir,'subsystem','Electronics','required_qty',2,'est_unit_cost_paise',42000,'supplier_id',s_robu));
  b_servo := ims.add_bom_entry(jsonb_build_object('project_id',p_arm,'component_id',c_servo,'subsystem','Mechanical','required_qty',6,'est_unit_cost_paise',38000,'priority',1,'supplier_id',s_craze));
  perform ims.add_bom_entry(jsonb_build_object('project_id',p_arm,'component_id',c_nano,'subsystem','Control System','required_qty',2,'est_unit_cost_paise',35000));
  perform ims.add_bom_entry(jsonb_build_object('project_id',p_arm,'component_id',c_bearing,'subsystem','Mechanical','required_qty',12,'est_unit_cost_paise',3500));
  b_bot_motor := ims.add_bom_entry(jsonb_build_object('project_id',p_bot,'component_id',c_motor,'subsystem','Mechanical','required_qty',4,'est_unit_cost_paise',22000,'supplier_id',s_dna));
  b_lipo := ims.add_bom_entry(jsonb_build_object('project_id',p_bot,'component_id',c_lipo,'subsystem','Electrical','required_qty',3,'est_unit_cost_paise',165000,'priority',1,'supplier_id',s_dna));
  perform ims.add_bom_entry(jsonb_build_object('project_id',p_bot,'component_id',c_screw,'subsystem','Fabrication','required_qty',60,'est_unit_cost_paise',200,'priority',3));

  perform ims.move_stock(jsonb_build_object('component_id',c_motor,'type','allocate','qty',4,'project_id',p_lf));
  perform ims.move_stock(jsonb_build_object('component_id',c_motor,'type','allocate','qty',2,'project_id',p_bot));
  perform ims.move_stock(jsonb_build_object('component_id',c_nano,'type','allocate','qty',1,'project_id',p_lf));
  perform ims.move_stock(jsonb_build_object('component_id',c_nano,'type','allocate','qty',2,'project_id',p_arm));
  perform ims.move_stock(jsonb_build_object('component_id',c_iron,'type','borrow','qty',1,'for_member_id',m[6]));

  -- common fund: several instalments, two part-paid, one not yet paid
  for i in 1..7 loop
    perform ims.post_txn(jsonb_build_object('type','fund_deposit','sender_id',m[i],'fund_id',fund,'amount_paise',100000,'occurred_at',now()-interval '100 days'+(i||' hours')::interval,'method','UPI','reference_no','DEMO-DEP-'||i,'verified',true,'is_demo',true));
  end loop;
  perform ims.post_txn(jsonb_build_object('type','fund_deposit','sender_id',m[8],'fund_id',fund,'amount_paise',30000,'occurred_at',now()-interval '95 days','method','Cash','verified',true,'is_demo',true));
  perform ims.post_txn(jsonb_build_object('type','fund_deposit','sender_id',m[8],'fund_id',fund,'amount_paise',20000,'occurred_at',now()-interval '40 days','method','UPI','verified',true,'is_demo',true));
  perform ims.post_txn(jsonb_build_object('type','fund_deposit','sender_id',m[9],'fund_id',fund,'amount_paise',50000,'occurred_at',now()-interval '90 days','method','UPI','verified',true,'is_demo',true));

  -- PO 1: five of ten members, unequal amounts (Rs 5,000)
  po1 := ims.save_purchase(jsonb_build_object('purchase_date',today-75,'supplier_id',s_robu,'project_id',p_lf,'requested_by',m[1],'invoice_no','DEMO-INV-001','supplier_order_id','DEMO-ORD-1001',
    'gst_paise',70000,'shipping_paise',10000,'discount_paise',4000,'payment_method','UPI','is_demo',true,'items',jsonb_build_array(
      jsonb_build_object('name','N20 gear motor','component_id',c_motor,'bom_entry_id',b_motor,'qty',8,'unit_price_paise',22000),
      jsonb_build_object('name','L298N motor driver','component_id',c_driver,'bom_entry_id',b_driver,'qty',4,'unit_price_paise',14000),
      jsonb_build_object('name','IR sensor array','component_id',c_ir,'bom_entry_id',b_ir,'qty',2,'unit_price_paise',96000))));
  perform ims.set_purchase_status(po1,'approved'); perform ims.set_purchase_status(po1,'ordered'); perform ims.set_purchase_status(po1,'shipped');
  for i in 1..5 loop
    perform ims.post_txn(jsonb_build_object('type','advance','sender_id',m[i],'purchase_id',po1,'amount_paise',(array[200000,150000,50000,50000,50000])[i],
      'occurred_at',now()-interval '74 days','method','UPI','reference_no','DEMO-PO1-'||i,'verified',true,'is_demo',true));
  end loop;
  select jsonb_agg(jsonb_build_object('item_id',id,'qty',qty,'stock',true,'allocate',true)) into lines from ims.purchase_items where purchase_id=po1;
  perform ims.receive_items(po1, lines, today-68);

  -- PO 2: part common fund, part personal; partially delivered
  po2 := ims.save_purchase(jsonb_build_object('purchase_date',today-45,'supplier_id',s_craze,'project_id',p_arm,'requested_by',m[5],'invoice_no','DEMO-INV-002',
    'gst_paise',0,'shipping_paise',12000,'payment_method','UPI','expected_date',today+5,'is_demo',true,'items',jsonb_build_array(
      jsonb_build_object('name','MG996R servo','component_id',c_servo,'bom_entry_id',b_servo,'qty',6,'unit_price_paise',38000),
      jsonb_build_object('name','Aluminium brackets set','qty',1,'unit_price_paise',380000))));
  perform ims.set_purchase_status(po2,'approved'); perform ims.set_purchase_status(po2,'ordered');
  perform ims.post_txn(jsonb_build_object('type','fund_purchase','fund_id',fund,'purchase_id',po2,'amount_paise',300000,'occurred_at',now()-interval '44 days','method','UPI','is_demo',true));
  perform ims.post_txn(jsonb_build_object('type','advance','sender_id',m[6],'purchase_id',po2,'amount_paise',220000,'occurred_at',now()-interval '44 days','method','UPI','verified',true,'is_demo',true));
  perform ims.post_txn(jsonb_build_object('type','advance','sender_id',m[7],'purchase_id',po2,'amount_paise',100000,'occurred_at',now()-interval '43 days','method','Cash','verified',true,'is_demo',true));
  select jsonb_build_array(jsonb_build_object('item_id',id,'qty',4,'stock',true,'allocate',true)) into lines from ims.purchase_items where purchase_id=po2 and component_id=c_servo;
  perform ims.receive_items(po2, lines, today-30);

  -- PO 3: one member pays, another transfers a share to them
  po3 := ims.save_purchase(jsonb_build_object('purchase_date',today-35,'supplier_id',s_dna,'project_id',p_bot,'requested_by',m[7],'invoice_no','DEMO-INV-003',
    'payment_method','UPI','is_demo',true,'items',jsonb_build_array(jsonb_build_object('name','High torque drive motor','qty',2,'unit_price_paise',250000))));
  perform ims.set_purchase_status(po3,'approved'); perform ims.set_purchase_status(po3,'ordered');
  perform ims.post_txn(jsonb_build_object('type','advance','sender_id',m[1],'purchase_id',po3,'amount_paise',500000,'occurred_at',now()-interval '34 days','method','UPI','reference_no','DEMO-PO3-A','verified',true,'is_demo',true));
  perform ims.post_txn(jsonb_build_object('type','member_transfer','sender_id',m[2],'receiver_id',m[1],'purchase_id',po3,'amount_paise',100000,'occurred_at',now()-interval '33 days','method','UPI','reference_no','DEMO-TR-1','verified',true,'is_demo',true));
  select jsonb_agg(jsonb_build_object('item_id',id,'qty',qty,'stock',true)) into lines from ims.purchase_items where purchase_id=po3;
  perform ims.receive_items(po3, lines, today-28);

  -- PO 4: cash on delivery, fully from the common fund
  po4 := ims.save_purchase(jsonb_build_object('purchase_date',today-25,'supplier_id',s_local,'mode','cod','project_id',p_lf,'requested_by',m[4],'payment_method','Cash','is_demo',true,
    'invoice_no','DEMO-INV-004','items',jsonb_build_array(jsonb_build_object('name','Wires, solder and heat shrink','qty',1,'unit_price_paise',115000))));
  perform ims.set_purchase_status(po4,'approved'); perform ims.set_purchase_status(po4,'ordered');
  perform ims.post_txn(jsonb_build_object('type','fund_purchase','fund_id',fund,'purchase_id',po4,'amount_paise',115000,'occurred_at',now()-interval '25 days','method','Cash','is_demo',true));
  select jsonb_agg(jsonb_build_object('item_id',id,'qty',qty)) into lines from ims.purchase_items where purchase_id=po4;
  perform ims.receive_items(po4, lines, today-25);

  -- PO 5: waiting for approval
  perform ims.set_purchase_status(ims.save_purchase(jsonb_build_object('supplier_id',s_dna,'project_id',p_bot,'requested_by',m[9],'is_demo',true,
    'items',jsonb_build_array(jsonb_build_object('name','3S LiPo battery','component_id',c_lipo,'bom_entry_id',b_lipo,'qty',2,'unit_price_paise',165000)))), 'awaiting_approval');

  -- PO 6: reconstructed history with no invoice or proof, payment still unverified
  po6 := ims.save_purchase(jsonb_build_object('purchase_date',today-160,'supplier_id',s_local,'mode','cod','requested_by',m[10],'is_historical',true,'is_demo',true,
    'notes','Reconstructed from memory','items',jsonb_build_array(jsonb_build_object('name','Acrylic sheets','qty',3,'unit_price_paise',25000))));
  perform ims.post_txn(jsonb_build_object('type','advance','sender_id',m[10],'purchase_id',po6,'amount_paise',75000,'occurred_at',now()-interval '160 days','method','Cash','is_historical',true,'is_demo',true,'verified',false));

  -- Claim A: partly received, members not yet repaid
  rc1 := ims.save_claim(jsonb_build_object('is_demo',true,'purchases',jsonb_build_array(jsonb_build_object('purchase_id',po1),jsonb_build_object('purchase_id',po4))));
  perform ims.set_claim_stage(jsonb_build_object('id',rc1,'stage','submitted','date',today-20,'college_ref','DEMO/REIMB/17'));
  perform ims.set_claim_stage(jsonb_build_object('id',rc1,'stage','approved','date',today-10));
  perform ims.post_txn(jsonb_build_object('type','college_receipt','claim_id',rc1,'receiver_id',m[2],'amount_paise',400000,'occurred_at',now()-interval '5 days','method','Bank transfer','is_demo',true));
  -- Claim B: received in full and distributed
  rc2 := ims.save_claim(jsonb_build_object('is_demo',true,'purchases',jsonb_build_array(jsonb_build_object('purchase_id',po3))));
  perform ims.set_claim_stage(jsonb_build_object('id',rc2,'stage','submitted','date',today-22));
  perform ims.set_claim_stage(jsonb_build_object('id',rc2,'stage','approved','date',today-15));
  perform ims.post_txn(jsonb_build_object('type','college_receipt','claim_id',rc2,'receiver_id',m[2],'amount_paise',500000,'occurred_at',now()-interval '8 days','method','Bank transfer','is_demo',true));
  select jsonb_agg(jsonb_build_object('purchase_id',d.purchase_id,'member_id',d.member_id,'fund_id',d.fund_id,'amount_paise',d.suggested)) into lines from ims.suggest_distribution(rc2) d;
  perform ims.confirm_distribution(jsonb_build_object('claim_id',rc2,'lines',lines,'occurred_at',now()-interval '6 days','method','UPI','is_demo',true));
end $$;

create function ims.purge_demo_data(p_confirm text) returns jsonb language plpgsql security definer set search_path = ims, public as
$$
declare v_paths jsonb; v_users jsonb;
begin
  perform ims.need('settings.manage');
  if not (select demo_mode from ims.settings) then raise exception 'There is no demo data to remove.'; end if;
  if p_confirm is distinct from 'DELETE DEMO DATA' then raise exception 'Type DELETE DEMO DATA to confirm.'; end if;
  perform set_config('ims.purging','on', true);
  select coalesce(jsonb_agg(x.p),'[]') into v_paths from (select path p from ims.documents union all select thumb_path from ims.documents where thumb_path is not null) x;
  select coalesce(jsonb_agg(auth_user_id),'[]') into v_users from ims.members where is_demo and auth_user_id is not null and auth_user_id is distinct from auth.uid();
  update ims.members set photo_doc_id = null where photo_doc_id is not null;
  update ims.components set photo_doc_id = null where photo_doc_id is not null;
  delete from ims.document_links where true;
  delete from ims.documents where true;
  delete from ims.postings where true;
  delete from ims.transactions where true;
  delete from ims.claim_purchases where true;
  delete from ims.claims where true;
  delete from ims.stock_movements where true;
  delete from ims.tool_loans where true;
  delete from ims.project_allocations where true;
  delete from ims.purchase_items where true;
  delete from ims.purchases where true;
  delete from ims.bom_entries where true;
  update ims.funds set project_id = null where project_id is not null;
  delete from ims.projects where true;
  delete from ims.components where true;
  delete from ims.members where is_demo and (auth_user_id is null or auth_user_id is distinct from auth.uid());
  delete from ims.suppliers where is_demo;
  update ims.settings set demo_mode = false where true;
  delete from ims.audit_log where true;
  perform setval('ims.po_seq', 1, false), setval('ims.claim_seq', 1, false), setval('ims.txn_seq', 1, false), setval('ims.part_seq', 1, false), setval('ims.project_seq', 1, false);
  perform setval('ims.member_seq', greatest((select coalesce(max(substring(code from '\d+$')::int),0) from ims.members),1), (select count(*)>0 from ims.members));
  insert into ims.audit_log(actor_id, action, entity, label) values (ims.me(), 'delete', 'demo_data', 'All demonstration data removed');
  return jsonb_build_object('paths', v_paths, 'users', v_users);
end $$;

revoke all on function ims.load_demo_data(), ims.purge_demo_data(text) from public;
grant execute on function ims.load_demo_data(), ims.purge_demo_data(text) to authenticated;
-- ===== 0007_purchase_mode_cod.sql =====
-- Add COD as a selectable purchase mode. Keep offline accepted for existing records.
alter table ims.purchases drop constraint if exists purchases_mode_check;
alter table ims.purchases
  add constraint purchases_mode_check check (mode in ('online','cod','offline'));
-- ===== 0008_auth_logs_retention.sql =====
-- Log authentication events in the existing audit table and retain only the last year.
create function ims.log_auth_event(p_action text) returns void
language plpgsql security definer set search_path = ims, public as
$$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Authentication is required.' using errcode='42501'; end if;
  if p_action not in ('sign_in','sign_out') then raise exception 'Unsupported authentication event.'; end if;
  insert into ims.audit_log(actor_id, action, entity, entity_id)
  values ((select id from ims.members where auth_user_id=v_uid), p_action, 'authentication', v_uid::text);
end $$;
revoke all on function ims.log_auth_event(text) from public;
grant execute on function ims.log_auth_event(text) to authenticated;

create function ims.prune_audit_log() returns trigger
language plpgsql security definer set search_path = ims, public as
$$
begin
  if coalesce(current_setting('ims.purging', true),'') = 'on' then return new; end if;
  perform set_config('ims.purging','on',true);
  delete from ims.audit_log where at < now() - interval '365 days';
  perform set_config('ims.purging','off',true);
  return null;
end $$;
create trigger prune_audit_log after insert on ims.audit_log
for each statement execute function ims.prune_audit_log();
-- ===== 0009_claims_before_payment.sql =====
-- Allow finance admins to create reimbursement claims before purchase payments are recorded.
-- Claims remain capped at each purchase's total and cannot overlap other non-rejected claims.
create or replace function ims.save_claim(p jsonb) returns uuid
language plpgsql security definer set search_path = ims, public as
$$
declare v_id uuid; l jsonb; v_po uuid; v_amt bigint; v_total bigint; v_used bigint; v_no text;
begin
  perform ims.need('finance.manage');
  perform pg_advisory_xact_lock(918273);
  if jsonb_array_length(coalesce(p->'purchases','[]')) = 0 then raise exception 'Select at least one purchase.'; end if;
  insert into ims.claims(remarks, is_demo) values (nullif(p->>'remarks',''), coalesce((p->>'is_demo')::boolean,false)) returning id into v_id;
  for l in select * from jsonb_array_elements(p->'purchases') loop
    v_po := (l->>'purchase_id')::uuid;
    select po_no,total_paise into v_no,v_total from ims.purchases where id=v_po and status<>'cancelled';
    if not found then raise exception 'Purchase not found or cancelled.'; end if;
    select coalesce(sum(case when c.stage='rejected' then 0 else cp.claimed_paise end),0) into v_used
      from ims.claim_purchases cp join ims.claims c on c.id=cp.claim_id where cp.purchase_id=v_po;
    v_amt := coalesce(nullif(l->>'claimed_paise','')::bigint, v_total - v_used);
    if v_amt <= 0 then raise exception '% has nothing left to claim (already fully claimed).', v_no; end if;
    if v_amt > v_total - v_used then raise exception '% : claim exceeds the remaining purchase total.', v_no; end if;
    insert into ims.claim_purchases values (v_id, v_po, v_amt);
  end loop;
  return v_id;
end $$;

create or replace function ims.set_claim_stage(p jsonb) returns void
language plpgsql security definer set search_path = ims, public as
$$
declare v_id uuid := (p->>'id')::uuid; v_stage text := p->>'stage'; s record; v_app bigint := nullif(p->>'approved_paise','')::bigint;
        v_date date := coalesce(nullif(p->>'date','')::date, current_date); c ims.claims%rowtype;
begin
  perform ims.need('finance.manage');
  perform pg_advisory_xact_lock(918273);
  select * into c from ims.claims where id=v_id for update;
  select * into s from ims.claim_stats(v_id);
  if v_stage not in ('documents_pending','ready','submitted','under_review','approved','rejected') then raise exception 'Received stages are set automatically from receipts.'; end if;
  if s.received > 0 and v_stage <> 'approved' then raise exception 'Money has already been received on this claim.'; end if;
  if v_app is not null and (v_app > s.claimed or v_app < s.received) then raise exception 'Approved amount must be between the received and claimed amounts.'; end if;
  if c.stage = 'rejected' and v_stage <> 'rejected' and exists (
      select 1 from ims.claim_purchases cp join ims.purchases po on po.id=cp.purchase_id
      where cp.claim_id=v_id and cp.claimed_paise > po.total_paise
        - (select coalesce(sum(o.claimed_paise),0) from ims.claim_purchases o join ims.claims oc on oc.id=o.claim_id
           where o.purchase_id=cp.purchase_id and o.claim_id<>v_id and oc.stage<>'rejected')) then
    raise exception 'These purchases have since been claimed elsewhere.';
  end if;
  update ims.claims set stage=v_stage,
    approved_paise = case when v_stage='approved' then coalesce(v_app, approved_paise, s.claimed) else approved_paise end,
    submitted_on = case when v_stage='submitted' then v_date else submitted_on end,
    approved_on = case when v_stage='approved' then v_date else approved_on end,
    college_ref = coalesce(nullif(p->>'college_ref',''), college_ref),
    remarks = coalesce(nullif(p->>'remarks',''), remarks)
  where id=v_id;
  if v_stage='approved' and s.received > 0 then perform ims.refresh_claim_stage(v_id); end if;
end $$;
-- ===== 0010_delete_member.sql =====
-- Permanently delete a member who has no financial, purchase, stock or document history.
-- Anyone with records is refused: the ledger must stay complete. Set them to Archived instead (blocks sign-in, keeps history).
-- Returns the Supabase Auth user id so the app can remove the login too.
create function ims.delete_member(p_member uuid) returns uuid
language plpgsql security definer set search_path = ims, public as
$$
declare m ims.members%rowtype; v_me uuid;
begin
  perform ims.need('members.manage');
  select * into m from ims.members where id = p_member for update;
  if not found then raise exception 'Member not found.'; end if;
  select id into v_me from ims.members where auth_user_id = auth.uid();
  if v_me = p_member then raise exception 'You cannot delete your own account.'; end if;
  if ims.is_elevated(p_member) then
    perform ims.need('roles.manage');
    if not exists (
      select 1 from ims.member_roles mr join ims.roles r on r.id = mr.role_id
      join ims.members x on x.id = mr.member_id
      where r.name = 'Administrator' and mr.member_id <> p_member and x.status = 'active' and x.auth_user_id is not null) then
      raise exception 'This is the last active administrator. Make someone else an administrator first.';
    end if;
  end if;
  begin
    delete from ims.members where id = p_member;
  exception when foreign_key_violation then
    raise exception '% has purchases, payments, stock or documents on record, so they cannot be deleted. Set their status to Archived instead: they lose access and the history stays intact.', m.full_name;
  end;
  return m.auth_user_id;
end $$;
revoke all on function ims.delete_member(uuid) from public;
grant execute on function ims.delete_member(uuid) to authenticated;
-- ===== 0011_members_see_own_records.sql =====
-- Members see only the purchases, payments and claims they are part of. Finance, procurement and inventory
-- roles keep the full view they need to do their work.

create function ims.sees_all_purchases() returns boolean language sql stable security definer set search_path = ims, public as
$$ select ims.is_system() or ims.has_perm('finance.view') or ims.has_perm('purchases.manage')
       or ims.has_perm('purchases.approve') or ims.has_perm('inventory.manage') $$;

-- Mine: I asked for it, ordered it, or money on it came from or went to me (rejected payments included, so I can read why).
create function ims.my_purchase_ids() returns setof uuid language sql stable security definer set search_path = ims, public as
$$ select id from ims.purchases where ims.is_active() and (requested_by = ims.me() or ordered_by = ims.me())
   union
   select purchase_id from ims.transactions
    where ims.is_active() and purchase_id is not null and (sender_id = ims.me() or receiver_id = ims.me()) $$;

-- What a project has cost. Null for people who may not see the purchases behind the figure, never a partial sum.
create function ims.project_spent(p_project uuid) returns bigint language sql stable security definer set search_path = ims, public as
$$ select case when ims.sees_all_purchases() or ims.has_perm('projects.manage')
                 or (ims.is_active() and exists (select 1 from ims.projects where id = p_project and lead_id = ims.me()))
     then coalesce((select sum(x.amount_paise) from ims.postings x join ims.purchases po on po.id = x.purchase_id
                    where x.active and x.kind = 'spend' and po.project_id = p_project), 0)::bigint end $$;

-- Has this bank/UPI payment already been used for someone's purchase? Each reimbursement request makes its own purchase,
-- so the unique index, which is per purchase, cannot catch the same payment sent in twice. Looks past what the viewer can read.
create function ims.payment_already_used(p_reference text, p_amount bigint, p_key text) returns boolean
language sql stable security definer set search_path = ims, public as
$$ select ims.is_active() and exists (select 1 from ims.transactions
     where type='advance' and lower(reference_no)=lower(trim(p_reference)) and amount_paise=p_amount
       and reverses_id is null and not reversed and status<>'rejected' and idempotency_key is distinct from p_key) $$;

revoke all on function ims.sees_all_purchases(), ims.my_purchase_ids(), ims.project_spent(uuid), ims.payment_already_used(text,bigint,text) from public;
grant execute on function ims.sees_all_purchases(), ims.my_purchase_ids(), ims.project_spent(uuid), ims.payment_already_used(text,bigint,text) to authenticated;

drop policy read_active on ims.purchases;
create policy read on ims.purchases for select to authenticated using
  ((select ims.sees_all_purchases()) or id in (select ims.my_purchase_ids()));
drop policy read_active on ims.purchase_items;
create policy read on ims.purchase_items for select to authenticated using
  ((select ims.sees_all_purchases()) or purchase_id in (select ims.my_purchase_ids()));
drop policy read_active on ims.claim_purchases;
create policy read on ims.claim_purchases for select to authenticated using
  ((select ims.has_perm('finance.view')) or purchase_id in (select ims.my_purchase_ids()));
drop policy read_active on ims.claims;
create policy read on ims.claims for select to authenticated using
  ((select ims.has_perm('finance.view')) or exists (select 1 from ims.claim_purchases cp where cp.claim_id = claims.id));

-- Same definition as before, limited to the purchases the viewer may open.
create or replace view ims.purchase_money as
select po.id as purchase_id,
  coalesce(x.paid,0)::bigint as paid_paise,
  coalesce(x.outstanding,0)::bigint as outstanding_paise,
  coalesce(x.returned,0)::bigint as returned_paise,
  coalesce((select sum(cp.claimed_paise) from ims.claim_purchases cp join ims.claims c on c.id=cp.claim_id
            where cp.purchase_id=po.id and c.stage<>'rejected'),0)::bigint as claimed_paise,
  coalesce((select -sum(amount_paise) from ims.postings where active and kind='college_cash' and purchase_id=po.id),0)::bigint as reimbursed_paise,
  exists (select 1 from ims.document_links l join ims.documents d on d.id=l.document_id where l.purchase_id=po.id and d.category='invoice') as has_invoice,
  case when coalesce(x.paid,0) <= 0 then 'unpaid' when x.paid < po.total_paise then 'partial' else 'paid' end as payment_status
from ims.purchases po
left join lateral (
  select sum(amount_paise) filter (where kind='spend') paid, sum(amount_paise) filter (where kind='claim') outstanding,
         sum(amount_paise) filter (where kind='returned') returned
  from ims.postings where active and kind in ('spend','claim','returned') and purchase_id=po.id) x on true
where (select ims.sees_all_purchases()) or po.id in (select ims.my_purchase_ids());

-- Quantities on order must count every purchase, not only the viewer's, or the BOM would report false shortages.
create or replace view ims.bom_status with (security_invoker = false) as
with agg as (
  select b.*, coalesce(a.qty,0) as allocated_qty,
    coalesce((select sum(s.qty) from ims.stock_movements s where s.component_id=b.component_id and s.project_id=b.project_id and s.type='stock_out'),0) as consumed_qty,
    coalesce(o.requested,0) as requested_qty, coalesce(o.ordered,0) as ordered_qty, coalesce(o.received,0) as received_qty,
    coalesce(o.incoming,0) as incoming_qty, o.actual_unit_cost_paise
  from ims.bom_entries b
  left join ims.project_allocations a on a.component_id=b.component_id and a.project_id=b.project_id
  left join lateral (
    select sum(i.qty) filter (where p.status in ('requested','awaiting_approval','approved')) requested,
           sum(i.qty) filter (where p.status in ('ordered','shipped','partially_received','delivered')) ordered,
           sum(i.received_qty) received, sum(i.qty - i.stocked_qty) incoming,
           round(sum(i.qty * i.unit_price_paise) / nullif(sum(i.qty),0))::bigint actual_unit_cost_paise
    from ims.purchase_items i join ims.purchases p on p.id=i.purchase_id
    where i.bom_entry_id=b.id and p.status<>'cancelled') o on true
), need as (
  select agg.*, greatest(required_qty - allocated_qty - consumed_qty - incoming_qty, 0) as need_qty from agg
)
select n.*, c.part_id, c.name as component_name, c.specs, c.category, c.unit, c.qty_available,
  -- unallocated stock is shared out once, highest priority line first
  greatest(n.need_qty - greatest(c.qty_available - coalesce(sum(n.need_qty) over (
      partition by n.component_id order by n.priority, n.created_at, n.id rows between unbounded preceding and 1 preceding), 0), 0), 0) as shortage_qty,
  least(1, (n.allocated_qty + n.consumed_qty) / n.required_qty) as fulfilment
from need n join ims.components c on c.id=n.component_id where (select ims.is_active());

-- Invoices and quotations follow the purchase they belong to.
create or replace function ims.can_view_document(p_doc uuid) returns boolean language plpgsql stable security definer set search_path = ims, public as
$$
declare d ims.documents%rowtype; v_me uuid := ims.me();
begin
  if ims.is_system() then return true; end if;
  if not ims.is_active() then
    -- former members keep access to their own uploads and payment proofs only
    if v_me is null then return false; end if;
  end if;
  if ims.has_perm('documents.all') then return true; end if;
  select * into d from ims.documents where id=p_doc;
  if not found then return false; end if;
  if d.uploaded_by = v_me then return true; end if;
  if exists (select 1 from ims.document_links l left join ims.transactions t on t.id=l.transaction_id
             where l.document_id=p_doc and (l.member_id=v_me or t.sender_id=v_me or t.receiver_id=v_me)) then return true; end if;
  if not ims.is_active() then return false; end if;
  if d.category in ('datasheet','project','bom','photo') then return true; end if;
  if d.category = 'payment_proof' then return (select proofs_visible_to_all from ims.settings); end if;
  -- a quotation for a part or project is shared; one attached to a purchase is private like its invoice
  if d.category = 'quotation' and not exists (select 1 from ims.document_links where document_id=p_doc and purchase_id is not null) then return true; end if;
  if d.category in ('invoice','quotation') then
    return ims.has_perm('purchases.manage') or exists (
      select 1 from ims.document_links where document_id=p_doc and purchase_id in (select ims.my_purchase_ids()));
  end if;
  return false;
end $$;

create or replace function ims.recent_activity(p_limit int default 10)
returns table (at timestamptz, actor text, action text, entity text, entity_id text, label text)
language sql stable security definer set search_path = ims, public as
$$ select a.at, coalesce(m.full_name,'System'), a.action, a.entity, a.entity_id, a.label
   from ims.audit_log a left join ims.members m on m.id=a.actor_id
   where (select ims.is_active()) and ((select ims.has_perm('audit.view')) or a.actor_id=(select ims.me())
         or (a.entity='purchases' and ((select ims.sees_all_purchases()) or a.entity_id in (select id::text from ims.my_purchase_ids() id)))
         or a.entity in ('components','bom_entries','projects','stock_movements'))
     -- one upload writes a file row and a link row; show it once (the activity log keeps both)
     and not (a.entity='document_links' and exists (select 1 from ims.audit_log f where f.id=a.id-1 and f.entity='documents' and f.at=a.at))
   order by a.id desc limit least(p_limit,50) $$;

-- Other people's contributions are private unless an administrator switches this on under Settings.
alter table ims.settings alter column member_totals_visible set default false;
update ims.settings set member_totals_visible = false;

-- ===== 0011_member_readonly.sql =====
-- Plain members are read-only apart from recording their own payments and attaching proofs.
-- 'self.write' now means only that. Creating purchases needs the new 'purchases.request' permission (opt-in per role);
-- borrowing/allocating stock needs 'inventory.manage'; BOM edits need 'bom.edit'. Project leads lose their special rights
-- (give them a role with the permission instead).

-- Requesting a purchase is not a privilege: a role holding only these two is not "elevated".
create or replace function ims.is_elevated(p_member uuid) returns boolean language sql stable security definer set search_path = ims, public as
$$ select exists (select 1 from ims.member_roles mr join ims.roles r on r.id=mr.role_id
     where mr.member_id=p_member and not (r.permissions <@ array['self.write','purchases.request'])) $$;

drop policy if exists own_bom_upd on ims.bom_entries;
drop policy if exists own_bom_del on ims.bom_entries;
drop policy if exists lead_upd on ims.projects;

create or replace function ims.save_purchase(p jsonb) returns uuid language plpgsql security definer set search_path = ims, public as
$$
declare
  v_me uuid := ims.me();
  v_id uuid := nullif(p->>'id','')::uuid;
  v_mgr boolean := ims.is_system() or ims.has_perm('purchases.manage') or ims.has_perm('finance.manage');
  v_old ims.purchases%rowtype;
  item jsonb; v_keep uuid[] := '{}'; v_item uuid; v_total bigint; v_paid bigint;
  v_hist boolean := coalesce((p->>'is_historical')::boolean, false);
begin
  perform pg_advisory_xact_lock(918273);
  if v_id is null then
    if nullif(p->>'idempotency_key','') is not null then
      select id into v_id from ims.purchases where idempotency_key = p->>'idempotency_key';
      if found then return v_id; end if;
    end if;
    if not v_mgr then perform ims.need('purchases.request'); end if;
    if v_hist and not v_mgr then raise exception 'Only procurement or finance can enter historical purchases.' using errcode='42501'; end if;
  else
    select * into v_old from ims.purchases where id = v_id for update;
    if not found then raise exception 'Purchase not found.'; end if;
    if v_old.status = 'cancelled' then raise exception 'A cancelled purchase cannot be edited.'; end if;
    if not v_mgr and not (v_old.requested_by = v_me and v_old.status in ('requested','awaiting_approval')) then
      raise exception 'You can only edit your own request before it is approved.' using errcode='42501';
    end if;
  end if;
  if jsonb_array_length(coalesce(p->'items','[]')) = 0 then raise exception 'Add at least one item.'; end if;

  if v_id is null then
    insert into ims.purchases(po_no, purchase_date, requested_by, status, is_historical, is_demo, idempotency_key)
    values (null, coalesce(nullif(p->>'purchase_date','')::date, current_date),
            coalesce(case when ims.is_system() or ims.has_perm('settings.manage') then nullif(p->>'requested_by','')::uuid end, v_me),
            case when v_hist then 'delivered' else 'requested' end, v_hist, coalesce((p->>'is_demo')::boolean,false), nullif(p->>'idempotency_key',''))
    returning id into v_id;
  end if;
  update ims.purchases set
    purchase_date = coalesce(nullif(p->>'purchase_date','')::date, purchase_date),
    supplier_id = nullif(p->>'supplier_id','')::uuid,
    mode = coalesce(nullif(p->>'mode',''), 'online'),
    supplier_order_id = nullif(p->>'supplier_order_id',''),
    invoice_no = nullif(trim(p->>'invoice_no'),''),
    project_id = nullif(p->>'project_id','')::uuid,
    ordered_by = nullif(p->>'ordered_by','')::uuid,
    gst_paise = coalesce((p->>'gst_paise')::bigint,0),
    shipping_paise = coalesce((p->>'shipping_paise')::bigint,0),
    discount_paise = coalesce((p->>'discount_paise')::bigint,0),
    payment_method = nullif(p->>'payment_method',''),
    expected_date = nullif(p->>'expected_date','')::date,
    notes = nullif(p->>'notes',''),
    invoice_not_required = coalesce((p->>'invoice_not_required')::boolean,false)
  where id = v_id;

  for item in select * from jsonb_array_elements(p->'items') loop
    v_item := nullif(item->>'id','')::uuid;
    if v_item is null then
      insert into ims.purchase_items(purchase_id,name,component_id,bom_entry_id,url,qty,unit_price_paise)
      values (v_id, item->>'name', nullif(item->>'component_id','')::uuid, nullif(item->>'bom_entry_id','')::uuid,
              nullif(item->>'url',''), (item->>'qty')::numeric, (item->>'unit_price_paise')::bigint) returning id into v_item;
      if v_hist and v_old.id is null then update ims.purchase_items set received_qty = qty where id = v_item; end if;
    else
      update ims.purchase_items set name=item->>'name', url=nullif(item->>'url',''), qty=(item->>'qty')::numeric,
             unit_price_paise=(item->>'unit_price_paise')::bigint where id=v_item and purchase_id=v_id;
    end if;
    v_keep := v_keep || v_item;
  end loop;
  if exists (select 1 from ims.purchase_items where purchase_id=v_id and not id = any(v_keep) and received_qty > 0) then
    raise exception 'Items that have already been received cannot be removed.';
  end if;
  delete from ims.purchase_items where purchase_id=v_id and not id = any(v_keep);

  select coalesce(sum(round(qty * unit_price_paise)),0) into v_total from ims.purchase_items where purchase_id = v_id;
  select v_total + gst_paise + shipping_paise - discount_paise into v_total from ims.purchases where id = v_id;
  if v_total < 0 then raise exception 'The discount is larger than the purchase.'; end if;
  select coalesce(sum(amount_paise),0) into v_paid from ims.postings where active and kind='spend' and purchase_id=v_id;
  if v_total < v_paid then raise exception 'The total cannot be lower than what has already been paid. Record a supplier refund first.'; end if;
  update ims.purchases set total_paise = v_total where id = v_id;
  return v_id;
end $$;

create or replace function ims.move_stock(p jsonb) returns uuid language plpgsql security definer set search_path = ims, public as
$$
declare
  v_c uuid := (p->>'component_id')::uuid; v_type text := p->>'type';
  v_q numeric := coalesce((p->>'qty')::numeric, 0);
  v_pr uuid := nullif(p->>'project_id','')::uuid;
  v_me uuid := ims.me();
  v_for uuid := coalesce(nullif(p->>'for_member_id','')::uuid, ims.me());
  c ims.components%rowtype; v_alloc numeric; v_id uuid; v_inv boolean := ims.is_system() or ims.has_perm('inventory.manage');
begin
  select * into c from ims.components where id=v_c for update;   -- serialises movements of this part
  if not found then raise exception 'Component not found.'; end if;

  if v_type = 'borrow' or (v_type = 'return' and v_pr is null) then
    if not c.is_tool then raise exception 'Only reusable tools can be borrowed and returned.'; end if;
    if not v_inv then perform ims.need('inventory.manage'); end if;
    if v_for is null then raise exception 'Choose the member.'; end if;
  elsif v_type in ('allocate','return') then
    if not v_inv then perform ims.need('inventory.manage'); end if;
  else
    perform ims.need('inventory.manage');
  end if;

  if v_type <> 'transfer' then
    if v_type = 'adjustment' then
      if v_q = 0 then raise exception 'Enter a non-zero quantity.'; end if;
      if length(trim(coalesce(p->>'note',''))) < 3 then raise exception 'A stock adjustment needs a reason.'; end if;
    elsif v_q <= 0 then raise exception 'Quantity must be greater than zero.';
    end if;
  end if;
  if v_type = 'allocate' and v_pr is null then raise exception 'Choose the project.'; end if;
  if v_type in ('stock_out','damaged','lost','allocate','borrow') and not (v_type='stock_out' and v_pr is not null) and v_q > c.qty_available then
    raise exception 'Only % % of % available. The rest is allocated, borrowed or damaged.', c.qty_available::float, c.unit, c.name;
  end if;

  if v_type = 'stock_in' then update ims.components set qty_total = qty_total + v_q where id=v_c;
  elsif v_type = 'stock_out' and v_pr is null then update ims.components set qty_total = qty_total - v_q where id=v_c;
  elsif v_type = 'stock_out' or (v_type = 'return' and v_pr is not null) then
    select qty into v_alloc from ims.project_allocations where component_id=v_c and project_id=v_pr;
    if coalesce(v_alloc,0) < v_q then raise exception 'This project only has % allocated.', coalesce(v_alloc,0)::float; end if;
    update ims.project_allocations set qty = qty - v_q where component_id=v_c and project_id=v_pr;
    update ims.components set qty_allocated = qty_allocated - v_q, qty_total = qty_total - case when v_type='stock_out' then v_q else 0 end where id=v_c;
  elsif v_type = 'allocate' then
    insert into ims.project_allocations values (v_c, v_pr, v_q)
      on conflict (component_id, project_id) do update set qty = ims.project_allocations.qty + excluded.qty;
    update ims.components set qty_allocated = qty_allocated + v_q where id=v_c;
  elsif v_type = 'borrow' then
    insert into ims.tool_loans values (v_c, v_for, v_q)
      on conflict (component_id, member_id) do update set qty = ims.tool_loans.qty + excluded.qty;
    update ims.components set qty_borrowed = qty_borrowed + v_q where id=v_c;
  elsif v_type = 'return' then
    select qty into v_alloc from ims.tool_loans where component_id=v_c and member_id=v_for;
    if coalesce(v_alloc,0) < v_q then raise exception 'This member has only % borrowed.', coalesce(v_alloc,0)::float; end if;
    update ims.tool_loans set qty = qty - v_q where component_id=v_c and member_id=v_for;
    update ims.components set qty_borrowed = qty_borrowed - v_q where id=v_c;
  elsif v_type = 'damaged' then update ims.components set qty_damaged = qty_damaged + v_q where id=v_c;
  elsif v_type = 'repaired' then
    if v_q > c.qty_damaged then raise exception 'Only % damaged.', c.qty_damaged::float; end if;
    update ims.components set qty_damaged = qty_damaged - v_q where id=v_c;
  elsif v_type = 'lost' then update ims.components set qty_total = qty_total - v_q where id=v_c;
  elsif v_type = 'adjustment' then
    if c.qty_available + v_q < 0 then raise exception 'This would make stock negative. Return allocations first.'; end if;
    update ims.components set qty_total = qty_total + v_q where id=v_c;
  elsif v_type = 'transfer' then
    if coalesce(trim(p->>'location'),'') = '' then raise exception 'Enter the new location.'; end if;
    v_q := c.qty_total;
    update ims.components set location = p->>'location' where id=v_c;
  else raise exception 'Unknown movement type.';
  end if;
  update ims.components set updated_at = now() where id=v_c;

  insert into ims.stock_movements(component_id,type,qty,project_id,member_id,from_location,to_location,purchase_item_id,note)
  values (v_c, v_type, v_q, v_pr, case when v_type in ('borrow','return') and v_pr is null then v_for else v_me end,
          case when v_type='transfer' then c.location end, case when v_type='transfer' then p->>'location' end,
          nullif(p->>'purchase_item_id','')::uuid, nullif(p->>'note',''))
  returning id into v_id;
  return v_id;
end $$;

create or replace function ims.add_bom_entry(p jsonb) returns uuid language plpgsql security definer set search_path = ims, public as
$$
declare v_pr uuid := (p->>'project_id')::uuid; v_c uuid := nullif(p->>'component_id','')::uuid; v_id uuid; v_name text := trim(coalesce(p->>'name',''));
begin
  perform ims.need('bom.edit');
  if v_c is null then
    if v_name = '' then raise exception 'Pick an existing part or enter a new part name.'; end if;
    select id into v_c from ims.components where lower(name)=lower(v_name) limit 1;
    if v_c is null then
      insert into ims.components(name, category, specs, notes, unit_cost_paise)
      values (v_name, coalesce(nullif(p->>'category',''),'Miscellaneous'), nullif(p->>'specs',''), nullif(p->>'description',''),
              coalesce((p->>'est_unit_cost_paise')::bigint,0)) returning id into v_c;
    end if;
  end if;
  insert into ims.bom_entries(project_id,component_id,subsystem,required_qty,est_unit_cost_paise,supplier_id,url,priority,responsible_id,notes)
  values (v_pr, v_c, coalesce(nullif(p->>'subsystem',''),'Miscellaneous'), (p->>'required_qty')::numeric,
          coalesce((p->>'est_unit_cost_paise')::bigint,0), nullif(p->>'supplier_id','')::uuid, nullif(p->>'url',''),
          coalesce((p->>'priority')::int,2), nullif(p->>'responsible_id','')::uuid, nullif(p->>'notes',''))
  returning id into v_id;
  return v_id;
end $$;

-- Split a purchase between the people who actually bear its cost, in one step. For each share:
--   * the part of the purchase nobody has paid for yet is recorded as that person's own payment ('advance', or
--     'fund_purchase' for a fund);
--   * if the buyer already paid for it, the share moves off the buyer with a 'member_transfer' to the buyer.
-- Either way the person bears exactly their share, so a reimbursement goes back per person, never all to the buyer.
-- p: {purchase_id, buyer_id, shares:[{member_id|fund_id, paise}], occurred_at?, method?, verified?, idempotency_key?}
create or replace function ims.split_purchase(p jsonb) returns int language plpgsql security definer set search_path = ims, public as
$$
declare
  v_po uuid := (p->>'purchase_id')::uuid; v_buyer uuid := nullif(p->>'buyer_id','')::uuid; l jsonb;
  v_total bigint; v_unpaid bigint; v_sum bigint; v_bears bigint; v_d bigint; v_adv bigint; v_rest bigint; v_n int := 0;
  v_m uuid; v_f uuid; v_share bigint; v_key text := nullif(p->>'idempotency_key',''); v_holder text;
  v_base jsonb;
begin
  perform ims.need('finance.manage');
  perform pg_advisory_xact_lock(918273);
  select total_paise into v_total from ims.purchases where id = v_po and status <> 'cancelled';
  if not found then raise exception 'Purchase not found or cancelled.'; end if;
  if v_buyer is null then raise exception 'Choose who placed the order.'; end if;
  select coalesce(sum((e->>'paise')::bigint),0) into v_sum from jsonb_array_elements(p->'shares') e;
  if v_sum = 0 then raise exception 'Enter a share for at least one person.'; end if;
  if v_sum > v_total then raise exception 'The shares add up to more than the purchase total.'; end if;
  update ims.purchases set ordered_by = v_buyer where id = v_po;
  select v_total - coalesce(sum(amount_paise),0) into v_unpaid from ims.postings where active and kind = 'spend' and purchase_id = v_po;
  v_base := jsonb_build_object('purchase_id', v_po, 'occurred_at', p->>'occurred_at', 'method', p->>'method', 'verified', coalesce((p->>'verified')::boolean,false));

  -- the buyer first, so the others can be settled against what the buyer holds
  for l in select e from jsonb_array_elements(p->'shares') e order by (e->>'member_id') is not distinct from v_buyer::text desc loop
    v_m := nullif(l->>'member_id','')::uuid; v_f := nullif(l->>'fund_id','')::uuid; v_share := (l->>'paise')::bigint;
    continue when v_share <= 0;
    v_holder := coalesce(v_m::text, 'fund:' || v_f::text);
    select coalesce(sum(amount_paise),0) into v_bears from ims.postings
      where active and kind = case when v_f is null then 'contrib' else 'claim' end and purchase_id = v_po
        and member_id is not distinct from v_m and fund_id is not distinct from v_f;
    v_d := v_share - v_bears;
    continue when v_d <= 0;                                   -- already bears at least this much
    v_adv := least(v_d, v_unpaid); v_rest := v_d - v_adv;
    if v_adv > 0 then
      perform ims.post_txn(v_base || jsonb_build_object('type', case when v_f is null then 'advance' else 'fund_purchase' end,
        'sender_id', v_m, 'fund_id', v_f, 'amount_paise', v_adv, 'idempotency_key', case when v_key is not null then v_key || ':' || v_holder || ':pay' end));
      v_unpaid := v_unpaid - v_adv; v_n := v_n + 1;
    end if;
    if v_rest > 0 then
      if v_f is not null or v_m = v_buyer then
        raise exception 'Nothing is left unpaid to charge to this share, and it cannot be moved from the buyer. Check the shares against what is already recorded.';
      end if;
      perform ims.post_txn(v_base || jsonb_build_object('type', 'member_transfer', 'sender_id', v_m, 'receiver_id', v_buyer,
        'amount_paise', v_rest, 'idempotency_key', case when v_key is not null then v_key || ':' || v_holder || ':move' end));
      v_n := v_n + 1;
    end if;
  end loop;
  if v_n = 0 then raise exception 'These shares are already recorded. Nothing to add.'; end if;
  return v_n;
end $$;
revoke all on function ims.split_purchase(jsonb) from public;
grant execute on function ims.split_purchase(jsonb) to authenticated;

-- ===== 0012_events_club_budget.sql =====
-- Projects can now also be events, and the club has one overall budget.
alter table ims.projects add column kind text not null default 'project' check (kind in ('project','event'));
alter table ims.settings add column club_budget_paise bigint not null default 0 check (club_budget_paise >= 0);
grant update (club_budget_paise) on ims.settings to authenticated;

-- ===== 0013_bill_contributions.sql =====
-- Who is chipping in for each bill, and a per-bill view of what each person paid, got back, and is still owed.

create table ims.purchase_participants (
  purchase_id uuid not null references ims.purchases(id) on delete cascade,
  member_id uuid not null references ims.members(id),
  added_at timestamptz not null default now(),
  primary key (purchase_id, member_id)
);
create index on ims.purchase_participants (member_id);
alter table ims.purchase_participants enable row level security;
revoke all on ims.purchase_participants from public;
create trigger audit after insert or update or delete on ims.purchase_participants for each row execute function ims.audit();

-- Replace the list of people who share a bill. Anyone who has already put money in cannot be taken off.
create function ims.set_participants(p_po uuid, p_members uuid[]) returns void
language plpgsql security definer set search_path = ims, public as
$$ declare po ims.purchases%rowtype; m uuid;
begin
  perform pg_advisory_xact_lock(918273);
  select * into po from ims.purchases where id = p_po for update;
  if not found then raise exception 'Purchase not found.'; end if;
  if po.status = 'cancelled' then raise exception 'This purchase is cancelled.'; end if;
  if not (ims.is_system() or ims.has_perm('purchases.manage') or ims.has_perm('finance.manage')
          or (po.requested_by = ims.me() and ims.has_perm('self.write'))) then
    raise exception 'You do not have permission to change who shares this bill.' using errcode = '42501';
  end if;
  foreach m in array coalesce(p_members, '{}') loop
    if not exists (select 1 from ims.members where id = m and status = 'active') then
      raise exception 'Only active members can share a bill.';
    end if;
  end loop;
  if exists (
    select 1 from ims.purchase_participants x
    where x.purchase_id = p_po and not (x.member_id = any (coalesce(p_members, '{}')))
      and exists (select 1 from ims.postings p where p.active and p.purchase_id = p_po and p.member_id = x.member_id
                  and p.kind in ('contrib','claim','returned') and p.amount_paise <> 0)
  ) then
    raise exception 'Someone who has already paid towards this bill cannot be removed from it.';
  end if;
  delete from ims.purchase_participants where purchase_id = p_po and not (member_id = any (coalesce(p_members, '{}')));
  insert into ims.purchase_participants(purchase_id, member_id)
    select p_po, x from unnest(coalesce(p_members, '{}')) x on conflict do nothing;
end $$;

-- One row per bill and person (or fund): their equal share, what they put in, got back, and are still owed.
create function ims.bill_contributions()
returns table (purchase_id uuid, po_no text, purchase_date date, status text, project_id uuid, project text, total bigint,
               member_id uuid, fund_id uuid, holder text, share bigint, contributed bigint, returned bigint, owed bigint)
language plpgsql stable security definer set search_path = ims, public as
$$
#variable_conflict use_column
declare v_all boolean; v_me uuid := ims.me();
begin
  v_all := ims.is_system() or ims.has_perm('finance.view') or (ims.is_active() and (select member_totals_visible from ims.settings));
  return query
  with po as (
    select p.id, p.po_no, p.purchase_date, p.status, p.project_id, p.total_paise from ims.purchases p where p.status <> 'cancelled'
  ), part as (
    select x.purchase_id, x.member_id, row_number() over (partition by x.purchase_id order by x.member_id) rn,
           count(*) over (partition by x.purchase_id) n
    from ims.purchase_participants x
  ), sh as (
    select part.purchase_id, part.member_id,
           (po.total_paise / part.n + case when part.rn <= po.total_paise % part.n then 1 else 0 end)::bigint as share
    from part join po on po.id = part.purchase_id
  ), led as (
    select p.purchase_id, p.member_id, p.fund_id,
      coalesce(sum(p.amount_paise) filter (where p.kind='contrib' or (p.kind='claim' and p.fund_id is not null and t.type in ('fund_purchase','supplier_refund','repayment'))),0)::bigint as contributed,
      coalesce(sum(p.amount_paise) filter (where p.kind='returned' or (p.kind='fund_cash' and t.type='fund_restore')),0)::bigint as returned,
      coalesce(sum(p.amount_paise) filter (where p.kind='claim'),0)::bigint as owed
    from ims.postings p join ims.transactions t on t.id = p.txn_id
    where p.active and p.purchase_id is not null and p.kind in ('contrib','claim','returned','fund_cash')
      and num_nonnulls(p.member_id, p.fund_id) = 1
    group by p.purchase_id, p.member_id, p.fund_id
  ), keys as (
    select sh.purchase_id, sh.member_id, null::uuid as fund_id from sh
    union select led.purchase_id, led.member_id, led.fund_id from led
  )
  select po.id, po.po_no, po.purchase_date, po.status, po.project_id, coalesce(pr.name, 'Not linked to a project or event'), po.total_paise,
         k.member_id, k.fund_id, coalesce(m.full_name, f.name), sh.share,
         coalesce(led.contributed,0), coalesce(led.returned,0), coalesce(led.owed,0)
  from keys k join po on po.id = k.purchase_id
  left join sh on sh.purchase_id = k.purchase_id and sh.member_id = k.member_id
  left join led on led.purchase_id = k.purchase_id and led.member_id is not distinct from k.member_id and led.fund_id is not distinct from k.fund_id
  left join ims.projects pr on pr.id = po.project_id
  left join ims.members m on m.id = k.member_id
  left join ims.funds f on f.id = k.fund_id
  where (select ims.is_active()) and (v_all or k.member_id = v_me)
  order by po.purchase_date desc, po.po_no, 10;
end $$;

-- The people sharing one bill, whoever may see them (used to build the split screen).
create function ims.bill_participants(p_po uuid) returns table (member_id uuid, full_name text)
language sql stable security definer set search_path = ims, public as
$$ select m.id, m.full_name from ims.purchase_participants x join ims.members m on m.id = x.member_id
   where x.purchase_id = p_po and (select ims.is_active())
     and ((select ims.has_perm('finance.view')) or (select member_totals_visible from ims.settings) or m.id = (select ims.me()))
   order by m.full_name $$;

revoke all on function ims.set_participants(uuid, uuid[]), ims.bill_contributions(), ims.bill_participants(uuid) from public;
grant execute on function ims.set_participants(uuid, uuid[]), ims.bill_contributions(), ims.bill_participants(uuid) to authenticated;

-- ===== 0014_inhouse_auth.sql =====
-- In-house member onboarding/reset links and TOTP authenticator app (2FA) support.
-- Supabase Auth stays active for password verification and OAuth (e.g. Google),
-- while member setup/reset links never depend on Supabase emails.

create table if not exists ims.auth_tokens (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references ims.members(id) on delete cascade,
  purpose text not null check (purpose in ('setup', 'reset')),
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_by uuid references ims.members(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists auth_tokens_member_idx on ims.auth_tokens(member_id, purpose) where used_at is null;

alter table ims.auth_tokens enable row level security;
-- No policies for authenticated/anon: accessed only via server-side privileged connection.

create table if not exists ims.mfa_totp (
  member_id uuid primary key references ims.members(id) on delete cascade,
  secret_enc text not null,
  enabled boolean not null default false,
  verified_at timestamptz,
  recovery_hashes text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table ims.mfa_totp enable row level security;
-- No policies for authenticated/anon: secrets and hashes never leave the server.

alter table ims.settings add column if not exists require_mfa boolean not null default false;

-- ===== 0015_require_mfa_grant.sql =====
-- Settings are updated column by column, and 0014 added this one without allowing it, so saving Settings → Organisation failed.
-- Row level security still limits changes to people with settings.manage.
grant update (require_mfa) on ims.settings to authenticated;
COMMIT;