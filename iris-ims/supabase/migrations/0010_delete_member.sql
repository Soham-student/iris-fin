-- Permanently delete a member who has no financial, purchase, stock or document history.
-- Anyone with records is refused: the ledger must stay complete. Set them to Archived instead (blocks sign-in, keeps history).
-- Returns the Supabase Auth user id so the app can remove the login too.
create function ims.delete_member(p_member uuid) returns uuid
language plpgsql security definer set search_path = ims, public as
$$
declare m ims.members%rowtype; v_me uuid;
begin
  perform ims.need('members.manage');
  select * into m from ims.members where id = p_member for update;
  if not found then raise exception 'Member not found.'; end if;
  select id into v_me from ims.members where auth_user_id = auth.uid();
  if v_me = p_member then raise exception 'You cannot delete your own account.'; end if;
  if ims.is_elevated(p_member) then
    perform ims.need('roles.manage');
    if not exists (
      select 1 from ims.member_roles mr join ims.roles r on r.id = mr.role_id
      join ims.members x on x.id = mr.member_id
      where r.name = 'Administrator' and mr.member_id <> p_member and x.status = 'active' and x.auth_user_id is not null) then
      raise exception 'This is the last active administrator. Make someone else an administrator first.';
    end if;
  end if;
  begin
    delete from ims.members where id = p_member;
  exception when foreign_key_violation then
    raise exception '% has purchases, payments, stock or documents on record, so they cannot be deleted. Set their status to Archived instead: they lose access and the history stays intact.', m.full_name;
  end;
  return m.auth_user_id;
end $$;
revoke all on function ims.delete_member(uuid) from public;
grant execute on function ims.delete_member(uuid) to authenticated;
