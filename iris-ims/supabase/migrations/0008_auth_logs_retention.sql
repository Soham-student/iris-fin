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
