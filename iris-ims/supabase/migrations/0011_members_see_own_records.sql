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
