-- Migration modifiée localement pour corriger db reset. Déjà appliquée en prod, ne pas rejouer.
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
-- 1. Colonnes pour la raison de fin d'appel et l'identifiant d'appel dans messages
-- =============================================================================

ALTER TABLE public.calls
  ADD COLUMN IF NOT EXISTS end_reason text;

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS call_id uuid;

-- =============================================================================
-- 2. Contraintes
-- =============================================================================

-- Autoriser le statut 'busy' et conserver les statuts existants.
ALTER TABLE public.calls
  DROP CONSTRAINT IF EXISTS calls_status_check;

ALTER TABLE public.calls
  ADD CONSTRAINT calls_status_check
  CHECK (status IN ('ringing', 'accepted', 'declined', 'missed', 'ended', 'failed', 'cancelled', 'busy'));

-- end_reason optionnel, mais contrôlé quand présent.
ALTER TABLE public.calls
  DROP CONSTRAINT IF EXISTS calls_end_reason_check;

ALTER TABLE public.calls
  ADD CONSTRAINT calls_end_reason_check
  CHECK (end_reason IS NULL OR end_reason IN ('hangup', 'missed', 'cancelled', 'declined', 'busy', 'network', 'timeout'));

-- Clé étrangère optionnelle de messages vers calls.
ALTER TABLE public.messages
  DROP CONSTRAINT IF EXISTS messages_call_id_fkey;

ALTER TABLE public.messages
  ADD CONSTRAINT messages_call_id_fkey
  FOREIGN KEY (call_id) REFERENCES public.calls(id) ON DELETE SET NULL;

-- =============================================================================
-- 3. Type 'call_log' dans messages et contrainte de contenu associée
-- =============================================================================

ALTER TABLE public.messages
  DROP CONSTRAINT IF EXISTS messages_type_check;

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS audio_duration_ms integer;

ALTER TABLE public.messages
  ADD CONSTRAINT messages_type_check
  CHECK (type IN ('text', 'image', 'file', 'audio', 'call_log'));

ALTER TABLE public.messages
  DROP CONSTRAINT IF EXISTS messages_content_valid;

ALTER TABLE public.messages
  ADD CONSTRAINT messages_content_valid CHECK ((
    (deleted_at IS NOT NULL)
    OR (
      type = 'text'
      AND content IS NOT NULL
      AND char_length(btrim(content)) BETWEEN 1 AND 5000
      AND media_path IS NULL
      AND file_name IS NULL
      AND file_size IS NULL
      AND audio_duration_ms IS NULL
      AND call_id IS NULL
    )
    OR (
      type = 'image'
      AND media_path IS NOT NULL
      AND file_name IS NULL
      AND file_size IS NULL
      AND audio_duration_ms IS NULL
      AND call_id IS NULL
    )
    OR (
      type = 'file'
      AND media_path IS NOT NULL
      AND file_name IS NOT NULL
      AND file_size IS NOT NULL
      AND content IS NULL
      AND audio_duration_ms IS NULL
      AND call_id IS NULL
    )
    OR (
      type = 'audio'
      AND media_path IS NOT NULL
      AND audio_duration_ms IS NOT NULL
      AND file_name IS NULL
      AND file_size IS NULL
      AND content IS NULL
      AND call_id IS NULL
    )
    OR (
      type = 'call_log'
      AND call_id IS NOT NULL
      AND content IS NOT NULL
      AND media_path IS NULL
      AND file_name IS NULL
      AND file_size IS NULL
      AND audio_duration_ms IS NULL
    )
  ));

-- =============================================================================
-- 4. Index : un seul message call_log actif par appel
-- =============================================================================

CREATE UNIQUE INDEX IF NOT EXISTS messages_call_log_unique_call_id
  ON public.messages (call_id)
  WHERE type = 'call_log' AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS messages_call_id_idx
  ON public.messages USING btree (call_id);

-- =============================================================================
-- 5. Fonction utilitaire : création du message call_log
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
  if v_call.status in ('ringing', 'accepted') then
    return;
  end if;

  v_duration := case
    when v_call.started_at is not null and v_call.ended_at is not null
    then greatest(0, round(extract(epoch from (v_call.ended_at - v_call.started_at)))::integer)
    else 0
  end;

  v_content := jsonb_build_object(
    'callerId', v_call.caller_id,
    'calleeId', v_call.callee_id,
    'status', v_call.status,
    'endReason', v_call.end_reason,
    'durationSeconds', v_duration
  )::text;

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
-- 6. Fonction principale de fin d'appel (met à jour calls + crée le call_log)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.end_call(
  p_call_id uuid,
  p_status text,
  p_end_reason text default null
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
declare
  v_call public.calls%rowtype;
  v_user_id uuid;
  v_reason text;
begin
  v_user_id := auth.uid();

  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_call
  from public.calls
  where id = p_call_id;

  if not found then
    raise exception 'call_not_found';
  end if;

  if v_call.caller_id <> v_user_id and v_call.callee_id <> v_user_id then
    raise exception 'forbidden';
  end if;

  -- Idempotence : l'appel est déjà terminé
  if v_call.status in ('declined', 'missed', 'ended', 'failed', 'cancelled', 'busy') then
    return;
  end if;

  -- Seul le statut 'accepted' doit passer par update_call_status
  if p_status = 'accepted' then
    raise exception 'use_update_call_status_for_accepted';
  end if;

  -- Seul le destinataire peut décliner
  if p_status = 'declined' and v_call.callee_id <> v_user_id then
    raise exception 'forbidden';
  end if;

  -- Normalisation : 'cancelled' est un statut local uniquement ; en base on garde 'missed'
  v_reason := p_end_reason;

  if p_status = 'cancelled' then
    v_reason := coalesce(v_reason, 'cancelled');
  end if;

  -- Validation de la raison de fin
  if v_reason is not null and v_reason not in ('hangup', 'missed', 'cancelled', 'declined', 'busy', 'network', 'timeout') then
    raise exception 'invalid_end_reason';
  end if;

  -- Valeurs par défaut cohérentes avec le statut
  if v_reason is null then
    v_reason := case p_status
      when 'declined' then 'declined'
      when 'busy' then 'busy'
      when 'failed' then 'network'
      when 'missed' then 'timeout'
      when 'ended' then 'hangup'
      else 'hangup'
    end;
  end if;

  update public.calls
  set status = case
        when p_status = 'cancelled' then 'missed'
        else p_status
      end,
      end_reason = v_reason,
      ended_at = coalesce(ended_at, now())
  where id = p_call_id
  returning * into v_call;

  -- Créer le message call_log une seule fois
  perform public.create_call_log_message(p_call_id);
end;
$$;

-- =============================================================================
-- 7. Mise à jour de mark_call_missed pour accepter une raison de fin
-- =============================================================================

CREATE OR REPLACE FUNCTION public.mark_call_missed(
  p_call_id uuid,
  p_end_reason text default 'timeout'
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  perform public.end_call(p_call_id, 'missed', p_end_reason);
END;
$$;

-- =============================================================================
-- 8. Mise à jour de update_call_status : acceptation uniquement
-- =============================================================================

CREATE OR REPLACE FUNCTION public.update_call_status(
  p_call_id uuid,
  p_new_status text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
declare
  v_call public.calls%rowtype;
  v_user_id uuid;
begin
  v_user_id := auth.uid();

  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_call
  from public.calls
  where id = p_call_id;

  if not found then
    raise exception 'call_not_found';
  end if;

  if v_call.caller_id <> v_user_id and v_call.callee_id <> v_user_id then
    raise exception 'forbidden';
  end if;

  if v_call.status in ('declined', 'missed', 'ended', 'failed', 'cancelled', 'busy') then
    raise exception 'call_already_finished';
  end if;

  if p_new_status = 'accepted' then
    if v_call.status <> 'ringing' or v_call.callee_id <> v_user_id then
      raise exception 'forbidden';
    end if;

    update public.calls
    set status = 'accepted',
        started_at = now()
    where id = p_call_id;

    return;
  end if;

  -- Les autres statuts terminaux passent par end_call
  perform public.end_call(p_call_id, p_new_status, null);
end;
$$;

-- =============================================================================
-- 9. Mise à jour de start_call : appel occupé enregistré comme 'busy'
-- =============================================================================

CREATE OR REPLACE FUNCTION public.start_call(
  p_conversation_id uuid,
  p_callee_id uuid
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
      ended_at
    )
    values (
      p_conversation_id,
      v_caller_id,
      p_callee_id,
      'busy',
      'busy',
      now()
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
    status
  )
  values (
    p_conversation_id,
    v_caller_id,
    p_callee_id,
    'ringing'
  )
  returning *
  into v_new_call;

  return v_new_call;
end;
$$;

-- =============================================================================
-- 10. Droits
-- =============================================================================

GRANT ALL ON FUNCTION public.create_call_log_message(uuid) TO authenticated;
GRANT ALL ON FUNCTION public.create_call_log_message(uuid) TO service_role;

GRANT ALL ON FUNCTION public.end_call(uuid, text, text) TO authenticated;
GRANT ALL ON FUNCTION public.end_call(uuid, text, text) TO service_role;

GRANT ALL ON FUNCTION public.mark_call_missed(uuid, text) TO authenticated;
GRANT ALL ON FUNCTION public.mark_call_missed(uuid, text) TO service_role;

-- update_call_status reste accessible pour l'acceptation
GRANT ALL ON FUNCTION public.update_call_status(uuid, text) TO authenticated;
GRANT ALL ON FUNCTION public.update_call_status(uuid, text) TO service_role;
