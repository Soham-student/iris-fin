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
