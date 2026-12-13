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
