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
