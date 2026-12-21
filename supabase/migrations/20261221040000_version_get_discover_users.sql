create or replace function public.get_discover_users(p_limit integer default 100)
returns table(id uuid, username text, avatar_url text, last_seen_at timestamptz)
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  return query
  select p.id, p.username, p.avatar_url, p.last_seen_at
  from public.profiles p
  where p.id <> v_user_id
    and not exists (
      select 1 from public.friendships f
      where f.status in ('accepted', 'pending')
        and ((f.requester_id = v_user_id and f.addressee_id = p.id)
          or (f.addressee_id = v_user_id and f.requester_id = p.id))
    )
    and not exists (
      select 1 from public.blocked_users b
      where (b.blocker_id = v_user_id and b.blocked_id = p.id)
         or (b.blocker_id = p.id and b.blocked_id = v_user_id)
    )
  order by p.last_seen_at desc nulls last
  limit least(greatest(coalesce(p_limit, 100), 1), 100);
end;
$$;

revoke all on function public.get_discover_users(integer) from public, anon;
grant execute on function public.get_discover_users(integer) to authenticated;

