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
