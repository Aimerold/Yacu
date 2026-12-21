create or replace function public.group_call_should_be_lonely(p_call_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  -- Moins de deux personnes actives et plus aucune invitation en attente
  select count(*) filter (where status in ('accepted', 'joining', 'joined')) < 2
     and count(*) filter (where status = 'invited') = 0
  from public.call_participants
  where call_id = p_call_id;
$$;
