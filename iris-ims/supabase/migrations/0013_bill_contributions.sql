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
