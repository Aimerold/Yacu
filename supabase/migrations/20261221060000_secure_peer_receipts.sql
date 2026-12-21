create or replace function public.get_peer_receipts(p_conversation_id uuid)
returns table(peer_delivered_at timestamptz, peer_read_at timestamptz)
language plpgsql
security definer
set search_path to ''
as $$
begin
  if not public.is_conversation_member(p_conversation_id) then
    raise exception 'forbidden';
  end if;

  return query
  select cm.last_delivered_at, cm.last_read_at
  from public.conversation_members cm
  join public.conversations c on c.id = cm.conversation_id
  where cm.conversation_id = p_conversation_id
    and cm.user_id = case when c.user_a_id = auth.uid()
                          then c.user_b_id else c.user_a_id end;
end;
$$;

