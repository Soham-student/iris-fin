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
      if v < 0 then raise exception 'This is more than the outstanding amount for this person or fund (short by ₹%). Record a financial adjustment first if it is intended.', to_char(-v/100.0, 'FM999999990.00'); end if;
    elsif r.kind = 'fund_cash' then
      select coalesce(sum(amount_paise),0) into v from ims.postings where active and kind = 'fund_cash' and fund_id = r.fund_id;
      if v < 0 then raise exception 'The common fund does not have enough balance (short by ₹%).', to_char(-v/100.0, 'FM999999990.00'); end if;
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
