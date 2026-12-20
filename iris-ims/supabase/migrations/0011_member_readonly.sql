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
