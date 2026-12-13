-- Exclure les utilisateurs bloqués de search_available_users.
-- Un utilisateur bloqué par l'appelant, ou qui a bloqué l'appelant, ne doit pas
-- apparaître dans les résultats de recherche de membres à ajouter.

CREATE OR REPLACE FUNCTION public.search_available_users(
  p_conversation_id uuid,
  p_search text
)
RETURNS TABLE(
  id uuid,
  username text,
  display_name text,
  avatar_url text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
declare
  v_me          uuid := auth.uid();
  v_term        text := btrim(coalesce(p_search, ''));
  v_pattern     text;
  v_is_member   boolean;
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;

  select exists (
    select 1
    from public.conversation_members cm
    where cm.conversation_id = p_conversation_id
      and cm.user_id = v_me
  ) into v_is_member;

  if not v_is_member then
    raise exception 'not_a_member';
  end if;

  if char_length(v_term) > 50 then
    v_term := left(v_term, 50);
  end if;

  v_pattern := replace(replace(replace(v_term, '\', '\\'), '%', '\%'), '_', '\_');

  return query
  select
    p.id as id,
    p.username as username,
    p.display_name as display_name,
    p.avatar_url as avatar_url
  from public.profiles p
  where p.id <> v_me
    and not exists (
      select 1
      from public.conversation_members cm
      where cm.conversation_id = p_conversation_id
        and cm.user_id = p.id
    )
    and not exists (
      select 1
      from public.blocked_users b
      where (b.blocker_id = v_me and b.blocked_id = p.id)
         or (b.blocker_id = p.id and b.blocked_id = v_me)
    )
    and (
      char_length(v_term) = 0
      or p.username ilike ('%' || v_pattern || '%') escape '\'
      or p.display_name ilike ('%' || v_pattern || '%') escape '\'
    )
  order by p.username asc
  limit 50;
end;
$$;

ALTER FUNCTION public.search_available_users(uuid, text) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.search_available_users(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.search_available_users(uuid, text) FROM anon;
GRANT ALL ON FUNCTION public.search_available_users(uuid, text) TO authenticated;
GRANT ALL ON FUNCTION public.search_available_users(uuid, text) TO service_role;
