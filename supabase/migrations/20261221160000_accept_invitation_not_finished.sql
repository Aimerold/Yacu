

create or replace function public.accept_call_invitation(p_call_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_participant public.call_participants%rowtype;
  v_call public.calls%rowtype;
begin
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_call
  from public.calls
  where id = p_call_id
  for update;

  if not found then
    raise exception 'call_not_found';
  end if;

  if v_call.type <> 'group' then
    raise exception 'use_update_call_status_for_private';
  end if;

  if v_call.status in ('declined', 'missed', 'ended', 'failed', 'cancelled', 'busy') then
    raise exception 'call_already_finished';
  end if;

  select * into v_participant
  from public.call_participants
  where call_id = p_call_id and user_id = v_user_id
  for update;

  if not found then
    raise exception 'not_invited';
  end if;

  if v_participant.status <> 'invited' then
    raise exception 'invitation_already_handled';
  end if;

  if not public.is_conversation_member_for_user(v_call.conversation_id, v_user_id) then
    raise exception 'forbidden';
  end if;

  update public.call_participants
  set status = 'accepted', accepted_at = now(), updated_at = now()
  where call_id = p_call_id and user_id = v_user_id;

  if v_call.status = 'ringing' then
    update public.calls
    set status = 'accepted', lonely_since_at = null
    where id = p_call_id;
  end if;
end;
$$;

