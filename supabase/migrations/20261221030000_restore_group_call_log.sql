create or replace function public.create_call_log_message(p_call_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_call public.calls%rowtype;
  v_duration integer;
  v_data jsonb;
begin
  if exists (
    select 1 from public.messages
    where call_id = p_call_id and type = 'call_log' and deleted_at is null
  ) then
    return;
  end if;

  select * into v_call from public.calls where id = p_call_id;

  if not found then
    raise exception 'call_not_found';
  end if;

  if v_call.status in ('ringing', 'accepted', 'ongoing') then
    return;
  end if;

  v_duration := case
    when v_call.started_at is not null and v_call.ended_at is not null
    then greatest(0, round(extract(epoch from (v_call.ended_at - v_call.started_at)))::integer)
    else 0
  end;

  v_data := jsonb_build_object(
    'callerId', v_call.caller_id,
    'type', v_call.type,
    'status', v_call.status,
    'endReason', v_call.end_reason,
    'durationSeconds', v_duration,
    'mode', coalesce(v_call.mode, 'audio')
  );

  if v_call.type = 'group' then
    v_data := v_data || jsonb_build_object(
      'initiatorId', v_call.initiator_id,
      'participants', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'userId', cp.user_id, 'role', cp.role, 'status', cp.status
        )), '[]'::jsonb)
        from public.call_participants cp
        where cp.call_id = p_call_id
      )
    );
  else
    v_data := v_data || jsonb_build_object('calleeId', v_call.callee_id);
  end if;

  insert into public.messages (conversation_id, sender_id, type, content, call_id)
  values (v_call.conversation_id, v_call.caller_id, 'call_log', v_data::text, v_call.id);
end;
$$;

