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
-- 1. Prise en charge du mode vidéo pour les appels privés.
-- =============================================================================
-- Cette migration adapte les RPC existantes pour accepter et propager le mode
-- d'appel ('audio' ou 'video'). Elle est rétrocompatible : les anciens clients
-- qui appellent `start_call(p_conversation_id, p_callee_id)` continuent de
-- démarrer un appel audio.
-- =============================================================================

-- =============================================================================
-- 2. Nouvelle signature start_call : conversation, destinataire et mode.
-- =============================================================================
-- Contrainte obligatoire : pas de valeur DEFAULT pour p_mode. Cela permet
-- à PostgREST de résoudre sans ambiguïté la surcharge avec la signature
-- historique à deux arguments.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.start_call(
  p_conversation_id uuid,
  p_callee_id uuid,
  p_mode text
)
RETURNS public.calls
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
declare
  v_caller_id uuid;
  v_existing_call public.calls%rowtype;
  v_new_call public.calls%rowtype;
begin
  v_caller_id := auth.uid();

  if v_caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if v_caller_id = p_callee_id then
    raise exception 'cannot_call_yourself';
  end if;

  if p_mode is null or p_mode not in ('audio', 'video') then
    raise exception 'invalid_call_mode';
  end if;

  -- Un appel sonne déjà dans cette conversation
  select *
  into v_existing_call
  from public.calls
  where conversation_id = p_conversation_id
    and status = 'ringing'
  for update;

  if found then
    raise exception 'call_already_ringing';
  end if;

  -- L'appelant est déjà en appel
  if exists (
    select 1
    from public.calls
    where (caller_id = v_caller_id or callee_id = v_caller_id)
      and status in ('ringing', 'accepted')
  ) then
    raise exception 'user_already_in_call';
  end if;

  -- Le destinataire est déjà en appel : on crée un appel terminé 'busy'
  if exists (
    select 1
    from public.calls
    where (caller_id = p_callee_id or callee_id = p_callee_id)
      and status in ('ringing', 'accepted')
  ) then
    insert into public.calls (
      conversation_id,
      caller_id,
      callee_id,
      status,
      end_reason,
      ended_at,
      type,
      mode
    )
    values (
      p_conversation_id,
      v_caller_id,
      p_callee_id,
      'busy',
      'busy',
      now(),
      'private',
      p_mode
    )
    returning *
    into v_new_call;

    perform public.create_call_log_message(v_new_call.id);

    return v_new_call;
  end if;

  insert into public.calls (
    conversation_id,
    caller_id,
    callee_id,
    status,
    type,
    mode
  )
  values (
    p_conversation_id,
    v_caller_id,
    p_callee_id,
    'ringing',
    'private',
    p_mode
  )
  returning *
  into v_new_call;

  return v_new_call;
end;
$$;

-- =============================================================================
-- 3. Signature historique : wrapper qui force le mode 'audio'.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.start_call(
  p_conversation_id uuid,
  p_callee_id uuid
)
RETURNS public.calls
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  select public.start_call(p_conversation_id, p_callee_id, 'audio'::text);
$$;

-- =============================================================================
-- 4. Mise à jour de create_call_log_message : inclure le mode d'appel.
-- =============================================================================
-- On conserve la compatibilité privé/groupe introduite par la migration
-- 20261218202000_backend_group_call_foundations.sql et on ajoute le champ
-- `mode` dans le JSON des deux branches.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.create_call_log_message(p_call_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
declare
  v_call public.calls%rowtype;
  v_duration integer;
  v_content text;
  v_participants jsonb;
begin
  -- Idempotence : ne pas recréer un call_log existant
  if exists (
    select 1 from public.messages
    where call_id = p_call_id
      and type = 'call_log'
      and deleted_at is null
  ) then
    return;
  end if;

  select * into v_call
  from public.calls
  where id = p_call_id;

  if not found then
    raise exception 'call_not_found';
  end if;

  -- Ne pas créer de log pour un appel encore actif
  if v_call.status in ('ringing', 'accepted', 'ongoing') then
    return;
  end if;

  v_duration := case
    when v_call.started_at is not null and v_call.ended_at is not null
    then greatest(0, round(extract(epoch from (v_call.ended_at - v_call.started_at)))::integer)
    else 0
  end;

  if v_call.type = 'group' then
    select coalesce(jsonb_agg(
      jsonb_build_object(
        'userId', cp.user_id,
        'role', cp.role,
        'status', cp.status
      )
    ), '[]'::jsonb)
    into v_participants
    from public.call_participants cp
    where cp.call_id = p_call_id;

    v_content := jsonb_build_object(
      'callerId', v_call.caller_id,
      'initiatorId', v_call.initiator_id,
      'type', v_call.type,
      'status', v_call.status,
      'endReason', v_call.end_reason,
      'durationSeconds', v_duration,
      'mode', coalesce(v_call.mode, 'audio'),
      'participants', v_participants
    )::text;
  else
    v_content := jsonb_build_object(
      'callerId', v_call.caller_id,
      'calleeId', v_call.callee_id,
      'type', v_call.type,
      'status', v_call.status,
      'endReason', v_call.end_reason,
      'durationSeconds', v_duration,
      'mode', coalesce(v_call.mode, 'audio')
    )::text;
  end if;

  insert into public.messages (
    conversation_id,
    sender_id,
    type,
    content,
    call_id
  ) values (
    v_call.conversation_id,
    v_call.caller_id,
    'call_log',
    v_content,
    v_call.id
  );
end;
$$;

-- =============================================================================
-- 5. Droits stricts
-- =============================================================================

-- start_call à 3 arguments : uniquement authenticated et service_role.
REVOKE ALL ON FUNCTION public.start_call(uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.start_call(uuid, uuid, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.start_call(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.start_call(uuid, uuid, text) TO service_role;

-- start_call à 2 arguments : uniquement authenticated et service_role.
REVOKE ALL ON FUNCTION public.start_call(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.start_call(uuid, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.start_call(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.start_call(uuid, uuid) TO service_role;

-- create_call_log_message : seul service_role peut l'appeler directement.
-- Les appels internes depuis les fonctions SECURITY DEFINER fonctionnent car
-- leur propriétaire (postgres) est également propriétaire de cette fonction.
REVOKE ALL ON FUNCTION public.create_call_log_message(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_call_log_message(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.create_call_log_message(uuid) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.create_call_log_message(uuid) TO service_role;

-- =============================================================================
-- 6. Rechargement du cache PostgREST
-- =============================================================================

NOTIFY pgrst, 'reload schema';
