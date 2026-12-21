create or replace function public.touch_presence()
returns void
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

  insert into public.user_presence (user_id, last_active_at)
  values (v_user_id, now())
  on conflict (user_id) do update set last_active_at = now();

  -- conservé : l'écran Contacts utilise encore cette colonne
  update public.profiles set last_seen_at = now() where id = v_user_id;
end;
$$;
