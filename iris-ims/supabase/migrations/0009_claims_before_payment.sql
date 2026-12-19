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
