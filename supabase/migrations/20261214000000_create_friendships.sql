-- ============================================================================
-- Migration : création du schéma d'amitiés (friendships).
--
-- Contexte : ces objets existent déjà dans la base de production via le snapshot
-- 000_full_schema.sql. Cette migration est rendue idempotente pour pouvoir
-- s'appliquer sur un schéma existant sans échec.
--
-- À appliquer avec : npx supabase migration up
-- Puis exécuter les tests SQL de sécurité listés dans RAPPORT_AMITIES.md.
-- ============================================================================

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

-- ----------------------------------------------------------------------------
-- 1. Table public.friendships
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.friendships (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  requester_id uuid NOT NULL,
  addressee_id uuid NOT NULL,
  status text DEFAULT 'pending'::text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT friendships_different_users CHECK (requester_id <> addressee_id),
  CONSTRAINT friendships_status_check CHECK (status = ANY (ARRAY['pending'::text, 'accepted'::text]))
);

ALTER TABLE public.friendships OWNER TO postgres;

-- Clé primaire
ALTER TABLE ONLY public.friendships
  DROP CONSTRAINT IF EXISTS friendships_pkey;
ALTER TABLE ONLY public.friendships
  ADD CONSTRAINT friendships_pkey PRIMARY KEY (id);

-- Clés étrangères
ALTER TABLE ONLY public.friendships
  DROP CONSTRAINT IF EXISTS friendships_requester_id_fkey;
ALTER TABLE ONLY public.friendships
  ADD CONSTRAINT friendships_requester_id_fkey
    FOREIGN KEY (requester_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.friendships
  DROP CONSTRAINT IF EXISTS friendships_addressee_id_fkey;
ALTER TABLE ONLY public.friendships
  ADD CONSTRAINT friendships_addressee_id_fkey
    FOREIGN KEY (addressee_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

-- Index
DROP INDEX IF EXISTS public.friendships_requester_id_idx;
CREATE INDEX IF NOT EXISTS friendships_requester_id_idx
  ON public.friendships USING btree (requester_id);

DROP INDEX IF EXISTS public.friendships_addressee_id_idx;
CREATE INDEX IF NOT EXISTS friendships_addressee_id_idx
  ON public.friendships USING btree (addressee_id);

DROP INDEX IF EXISTS public.friendships_unique_user_pair_idx;
CREATE UNIQUE INDEX friendships_unique_user_pair_idx
  ON public.friendships USING btree (
    LEAST(requester_id, addressee_id),
    GREATEST(requester_id, addressee_id)
  );

-- ----------------------------------------------------------------------------
-- 2. RLS
-- ----------------------------------------------------------------------------

ALTER TABLE public.friendships ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS friendships_select_participants ON public.friendships;
CREATE POLICY friendships_select_participants
  ON public.friendships
  FOR SELECT
  TO authenticated
  USING (requester_id = auth.uid() OR addressee_id = auth.uid());

-- ----------------------------------------------------------------------------
-- 3. Fonctions utilitaires amitiés
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.friendships_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
begin
  new.updated_at := now();
  return new;
end;
$$;

ALTER FUNCTION public.friendships_set_updated_at() OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.friendships_remove_on_block()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
begin
  perform pg_advisory_xact_lock(
    hashtextextended(
      least(new.blocker_id::text, new.blocked_id::text) || ':' ||
        greatest(new.blocker_id::text, new.blocked_id::text),
      0
    )
  );

  delete from public.friendships f
  where (f.requester_id = new.blocker_id and f.addressee_id = new.blocked_id)
     or (f.requester_id = new.blocked_id and f.addressee_id = new.blocker_id);

  return new;
end;
$$;

ALTER FUNCTION public.friendships_remove_on_block() OWNER TO postgres;

-- ----------------------------------------------------------------------------
-- 4. Triggers
-- ----------------------------------------------------------------------------

DROP TRIGGER IF EXISTS friendships_set_updated_at_trigger ON public.friendships;
CREATE TRIGGER friendships_set_updated_at_trigger
  BEFORE UPDATE ON public.friendships
  FOR EACH ROW
  EXECUTE FUNCTION public.friendships_set_updated_at();

DROP TRIGGER IF EXISTS blocked_users_remove_friendship_trigger ON public.blocked_users;
CREATE TRIGGER blocked_users_remove_friendship_trigger
  AFTER INSERT ON public.blocked_users
  FOR EACH ROW
  EXECUTE FUNCTION public.friendships_remove_on_block();

-- ----------------------------------------------------------------------------
-- 5. Fonctions métier amitiés
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.send_friend_request(p_user_id uuid)
RETURNS public.friendships
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
declare
  v_user_id uuid := auth.uid();
  v_friendship public.friendships%rowtype;
  v_pending_count integer;
begin
  if v_user_id is null then
    raise exception using message = 'not_authenticated';
  end if;

  if p_user_id is null or p_user_id = v_user_id then
    raise exception using message = 'invalid_user';
  end if;

  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception using message = 'user_not_found';
  end if;

  if not exists (select 1 from public.profiles where id = v_user_id) then
    raise exception using message = 'user_not_found';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(
      least(v_user_id::text, p_user_id::text) || ':' ||
        greatest(v_user_id::text, p_user_id::text),
      0
    )
  );

  if exists (
    select 1
    from public.blocked_users bu
    where (bu.blocker_id = v_user_id and bu.blocked_id = p_user_id)
       or (bu.blocker_id = p_user_id and bu.blocked_id = v_user_id)
  ) then
    raise exception using message = 'blocked';
  end if;

  select *
    into v_friendship
  from public.friendships f
  where (f.requester_id = v_user_id and f.addressee_id = p_user_id)
     or (f.requester_id = p_user_id and f.addressee_id = v_user_id)
  for update;

  if found then
    if v_friendship.status = 'accepted'
       or v_friendship.requester_id = v_user_id then
      return v_friendship;
    end if;

    update public.friendships
    set status = 'accepted'
    where id = v_friendship.id
    returning * into v_friendship;

    return v_friendship;
  end if;

  perform 1
    from public.profiles
    where id = v_user_id
    for update;

  select count(*)::integer
    into v_pending_count
  from public.friendships f
  where f.requester_id = v_user_id
    and f.status = 'pending';

  if v_pending_count >= 50 then
    raise exception using message = 'too_many_requests';
  end if;

  insert into public.friendships (requester_id, addressee_id)
  values (v_user_id, p_user_id)
  returning * into v_friendship;

  return v_friendship;
end;
$$;

ALTER FUNCTION public.send_friend_request(uuid) OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.respond_friend_request(
  p_request_id uuid,
  p_accept boolean
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
declare
  v_user_id uuid := auth.uid();
  v_friendship public.friendships%rowtype;
begin
  if v_user_id is null then
    raise exception using message = 'not_authenticated';
  end if;

  select *
    into v_friendship
  from public.friendships f
  where f.id = p_request_id;

  if not found then
    raise exception using message = 'request_not_found';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(
      least(v_friendship.requester_id::text, v_friendship.addressee_id::text)
        || ':' ||
      greatest(v_friendship.requester_id::text, v_friendship.addressee_id::text),
      0
    )
  );

  select *
    into v_friendship
  from public.friendships f
  where f.id = p_request_id
  for update;

  if not found or v_friendship.status <> 'pending' then
    raise exception using message = 'request_not_found';
  end if;

  if v_friendship.addressee_id <> v_user_id then
    raise exception using message = 'forbidden';
  end if;

  if p_accept is null then
    raise exception using message = 'invalid_user';
  end if;

  if p_accept then
    update public.friendships
    set status = 'accepted'
    where id = v_friendship.id;

    return 'accepted';
  end if;

  delete from public.friendships where id = v_friendship.id;
  return 'declined';
end;
$$;

ALTER FUNCTION public.respond_friend_request(uuid, boolean) OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.cancel_friend_request(p_request_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
declare
  v_user_id uuid := auth.uid();
  v_friendship public.friendships%rowtype;
begin
  if v_user_id is null then
    raise exception using message = 'not_authenticated';
  end if;

  select *
    into v_friendship
  from public.friendships f
  where f.id = p_request_id;

  if not found then
    raise exception using message = 'request_not_found';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(
      least(v_friendship.requester_id::text, v_friendship.addressee_id::text)
        || ':' ||
      greatest(v_friendship.requester_id::text, v_friendship.addressee_id::text),
      0
    )
  );

  select *
    into v_friendship
  from public.friendships f
  where f.id = p_request_id
  for update;

  if not found or v_friendship.status <> 'pending' then
    raise exception using message = 'request_not_found';
  end if;

  if v_friendship.requester_id <> v_user_id then
    raise exception using message = 'forbidden';
  end if;

  delete from public.friendships where id = v_friendship.id;
end;
$$;

ALTER FUNCTION public.cancel_friend_request(uuid) OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.remove_friend(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception using message = 'not_authenticated';
  end if;

  if p_user_id is null or p_user_id = v_user_id then
    raise exception using message = 'invalid_user';
  end if;

  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception using message = 'user_not_found';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(
      least(v_user_id::text, p_user_id::text) || ':' ||
        greatest(v_user_id::text, p_user_id::text),
      0
    )
  );

  delete from public.friendships f
  where f.status = 'accepted'
    and (
      (f.requester_id = v_user_id and f.addressee_id = p_user_id)
      or (f.requester_id = p_user_id and f.addressee_id = v_user_id)
    );

  if not found then
    raise exception using message = 'not_friends';
  end if;
end;
$$;

ALTER FUNCTION public.remove_friend(uuid) OWNER TO postgres;

-- ----------------------------------------------------------------------------
-- 6. Publication Realtime
-- ----------------------------------------------------------------------------

-- Supabase active Realtime par défaut sur toutes les tables. Le client
-- s'abonne explicitement à public.friendships dans friendship.service.ts.
-- Si une politique de publication personnalisée est configurée, ajouter ici :
-- alter publication supabase_realtime add table public.friendships;

-- ----------------------------------------------------------------------------
-- 7. Grants
-- ----------------------------------------------------------------------------

REVOKE ALL ON TABLE public.friendships FROM PUBLIC;
GRANT ALL ON TABLE public.friendships TO service_role;
GRANT SELECT ON TABLE public.friendships TO authenticated;

REVOKE ALL ON FUNCTION public.send_friend_request(uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.send_friend_request(uuid) TO service_role;
GRANT ALL ON FUNCTION public.send_friend_request(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.respond_friend_request(uuid, boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.respond_friend_request(uuid, boolean) TO service_role;
GRANT ALL ON FUNCTION public.respond_friend_request(uuid, boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.cancel_friend_request(uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.cancel_friend_request(uuid) TO service_role;
GRANT ALL ON FUNCTION public.cancel_friend_request(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.remove_friend(uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.remove_friend(uuid) TO service_role;
GRANT ALL ON FUNCTION public.remove_friend(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.friendships_set_updated_at() FROM PUBLIC;
GRANT ALL ON FUNCTION public.friendships_set_updated_at() TO service_role;

REVOKE ALL ON FUNCTION public.friendships_remove_on_block() FROM PUBLIC;
GRANT ALL ON FUNCTION public.friendships_remove_on_block() TO service_role;
