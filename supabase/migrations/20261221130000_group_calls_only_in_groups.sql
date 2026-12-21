create or replace function public.check_private_call_allowed()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if new.callee_id is null then
    if not exists (select 1 from public.conversations c
                   where c.id = new.conversation_id and c.type = 'group') then
      raise exception 'not_a_group';
    end if;
    return new;
  end if;

  if (select count(*) from public.conversation_members m
      where m.conversation_id = new.conversation_id
        and m.user_id in (new.caller_id, new.callee_id)) <> 2 then
    raise exception 'not_conversation_member';
  end if;

  if exists (select 1 from public.blocked_users b
             where (b.blocker_id = new.caller_id and b.blocked_id = new.callee_id)
                or (b.blocker_id = new.callee_id and b.blocked_id = new.caller_id)) then
    raise exception 'call_blocked';
  end if;

  return new;
end;
$$;
