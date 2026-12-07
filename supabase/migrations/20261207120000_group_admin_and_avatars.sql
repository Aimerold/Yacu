SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


-- =============================================================================
-- FONCTIONNALITÉ 1 : promotion / rétrogradation des administrateurs de groupe
-- =============================================================================

CREATE OR REPLACE FUNCTION "public"."promote_to_admin"("p_conversation_id" "uuid", "p_user_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  -- Seul un admin peut promouvoir un membre.
  if not exists (
    select 1
    from public.conversation_members
    where conversation_id = p_conversation_id
      and user_id = auth.uid()
      and role = 'admin'
  ) then
    raise exception 'forbidden';
  end if;

  -- L'utilisateur cible doit être membre du groupe.
  if not exists (
    select 1
    from public.conversation_members
    where conversation_id = p_conversation_id
      and user_id = p_user_id
  ) then
    raise exception 'not_found';
  end if;

  update public.conversation_members
  set role = 'admin'
  where conversation_id = p_conversation_id
    and user_id = p_user_id;
end;
$$;


ALTER FUNCTION "public"."promote_to_admin"("p_conversation_id" "uuid", "p_user_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."demote_from_admin"("p_conversation_id" "uuid", "p_user_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_admin_count integer;
begin
  -- Seul un admin peut rétrograder un admin.
  if not exists (
    select 1
    from public.conversation_members
    where conversation_id = p_conversation_id
      and user_id = auth.uid()
      and role = 'admin'
  ) then
    raise exception 'forbidden';
  end if;

  -- L'utilisateur cible doit être admin du groupe.
  if not exists (
    select 1
    from public.conversation_members
    where conversation_id = p_conversation_id
      and user_id = p_user_id
      and role = 'admin'
  ) then
    raise exception 'not_found';
  end if;

  -- Un admin ne peut pas se rétrograder lui-même.
  if p_user_id = auth.uid() then
    raise exception 'cannot_demote_self';
  end if;

  -- Il doit rester au moins un admin après la rétrogradation.
  select count(*) into v_admin_count
  from public.conversation_members
  where conversation_id = p_conversation_id
    and role = 'admin';

  if v_admin_count <= 1 then
    raise exception 'last_admin';
  end if;

  update public.conversation_members
  set role = 'member'
  where conversation_id = p_conversation_id
    and user_id = p_user_id;
end;
$$;


ALTER FUNCTION "public"."demote_from_admin"("p_conversation_id" "uuid", "p_user_id" "uuid") OWNER TO "postgres";


-- =============================================================================
-- FONCTIONNALITÉ 2 : bucket et politiques pour les avatars de groupe
-- =============================================================================

-- Bucket public en lecture, restreint en écriture aux admins du groupe.
INSERT INTO storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
VALUES (
  'group-avatars',
  'group-avatars',
  true,
  2097152,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = true,
  file_size_limit = 2097152,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];


-- Vérifie que le fichier appartient bien à un groupe dont l'utilisateur est admin.
-- Le nom attendu est "<conversation_id>.jpg" (fichier à la racine du bucket).
CREATE OR REPLACE FUNCTION "public"."is_group_avatar_admin"("p_name" "text") RETURNS boolean
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select exists (
    select 1
    from public.conversation_members cm
    where cm.user_id = auth.uid()
      and cm.role = 'admin'
      and cm.conversation_id = (
        case
          when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]+$'
          then split_part(p_name, '.', 1)::uuid
          else null::uuid
        end
      )
  );
$$;


ALTER FUNCTION "public"."is_group_avatar_admin"("p_name" "text") OWNER TO "postgres";


-- Politiques d'accès au bucket group-avatars.
CREATE POLICY "Group avatars are publicly viewable"
  ON storage.objects
  FOR SELECT
  USING (bucket_id = 'group-avatars');


CREATE POLICY "Group admins can upload avatars"
  ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'group-avatars' AND public.is_group_avatar_admin(name));


CREATE POLICY "Group admins can replace avatars"
  ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'group-avatars' AND public.is_group_avatar_admin(name))
  WITH CHECK (bucket_id = 'group-avatars' AND public.is_group_avatar_admin(name));


CREATE POLICY "Group admins can delete avatars"
  ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'group-avatars' AND public.is_group_avatar_admin(name));


-- =============================================================================
-- GRANTS
-- =============================================================================

GRANT ALL ON FUNCTION "public"."promote_to_admin"("p_conversation_id" "uuid", "p_user_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."promote_to_admin"("p_conversation_id" "uuid", "p_user_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."promote_to_admin"("p_conversation_id" "uuid", "p_user_id" "uuid") TO "service_role";


GRANT ALL ON FUNCTION "public"."demote_from_admin"("p_conversation_id" "uuid", "p_user_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."demote_from_admin"("p_conversation_id" "uuid", "p_user_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."demote_from_admin"("p_conversation_id" "uuid", "p_user_id" "uuid") TO "service_role";


GRANT ALL ON FUNCTION "public"."is_group_avatar_admin"("p_name" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."is_group_avatar_admin"("p_name" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_group_avatar_admin"("p_name" "text") TO "service_role";
