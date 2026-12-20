
-- =============================================================================
-- YACU — Private audio/video calls
-- Migration: 20261219010000_private_audio_video_calls.sql
--
-- Scope:
--   - Private audio calls
--   - Private video calls
--   - Backward compatibility with existing audio clients
--   - Private call history
--
-- No group-call tables or RPCs are created here.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Add call mode and type.
-- Existing calls remain private audio calls.
-- -----------------------------------------------------------------------------

ALTER TABLE public.calls
  ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT 'audio',
  ADD COLUMN IF NOT EXISTS type text NOT NULL DEFAULT 'private';

-- -----------------------------------------------------------------------------
-- 2. Validate supported modes.
-- Do not restrict type to "private": future group calls may use this column.
-- -----------------------------------------------------------------------------

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.calls'::regclass
      AND conname = 'calls_mode_check'
  ) THEN
    ALTER TABLE public.calls
      ADD CONSTRAINT calls_mode_check
      CHECK (mode IN ('audio', 'video'));
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. Start private audio/video call.
-- -----------------------------------------------------------------------------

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
DECLARE
  v_caller_id uuid;
  v_existing_call public.calls%rowtype;
  v_new_call public.calls%rowtype;
BEGIN
  v_caller_id := auth.uid();

  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  IF p_conversation_id IS NULL OR p_callee_id IS NULL THEN
    RAISE EXCEPTION 'invalid_call_parameters';
  END IF;

  IF v_caller_id = p_callee_id THEN
    RAISE EXCEPTION 'cannot_call_yourself';
  END IF;

  IF p_mode IS NULL OR p_mode NOT IN ('audio', 'video') THEN
    RAISE EXCEPTION 'invalid_call_mode';
  END IF;

  -- Prevent two simultaneous ringing calls in the same conversation.
  SELECT *
  INTO v_existing_call
  FROM public.calls
  WHERE conversation_id = p_conversation_id
    AND status = 'ringing'
  FOR UPDATE;

  IF FOUND THEN
    RAISE EXCEPTION 'call_already_ringing';
  END IF;

  -- Prevent the caller from starting another call.
  IF EXISTS (
    SELECT 1
    FROM public.calls
    WHERE (caller_id = v_caller_id OR callee_id = v_caller_id)
      AND status IN ('ringing', 'accepted')
  ) THEN
    RAISE EXCEPTION 'user_already_in_call';
  END IF;

  -- Record a busy call if the recipient is already in a call.
  IF EXISTS (
    SELECT 1
    FROM public.calls
    WHERE (caller_id = p_callee_id OR callee_id = p_callee_id)
      AND status IN ('ringing', 'accepted')
  ) THEN
    INSERT INTO public.calls (
      conversation_id,
      caller_id,
      callee_id,
      status,
      end_reason,
      ended_at,
      type,
      mode
    )
    VALUES (
      p_conversation_id,
      v_caller_id,
      p_callee_id,
      'busy',
      'busy',
      now(),
      'private',
      p_mode
    )
    RETURNING * INTO v_new_call;

    PERFORM public.create_call_log_message(v_new_call.id);

    RETURN v_new_call;
  END IF;

  -- Create a ringing private call.
  INSERT INTO public.calls (
    conversation_id,
    caller_id,
    callee_id,
    status,
    type,
    mode
  )
  VALUES (
    p_conversation_id,
    v_caller_id,
    p_callee_id,
    'ringing',
    'private',
    p_mode
  )
  RETURNING * INTO v_new_call;

  RETURN v_new_call;
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. Backward compatibility: old two-argument calls remain audio calls.
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.start_call(
  p_conversation_id uuid,
  p_callee_id uuid
)
RETURNS public.calls
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT public.start_call(
    p_conversation_id,
    p_callee_id,
    'audio'::text
  );
$$;

-- -----------------------------------------------------------------------------
-- 5. Private call history.
-- Preserve existing call-log behavior and include the call mode.
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_call_log_message(
  p_call_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_call public.calls%rowtype;
  v_duration integer;
  v_content text;
BEGIN
  -- Avoid duplicate call-log messages.
  IF EXISTS (
    SELECT 1
    FROM public.messages
    WHERE call_id = p_call_id
      AND type = 'call_log'
      AND deleted_at IS NULL
  ) THEN
    RETURN;
  END IF;

  SELECT *
  INTO v_call
  FROM public.calls
  WHERE id = p_call_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'call_not_found';
  END IF;

  -- Do not log calls that are still active.
  IF v_call.status IN ('ringing', 'accepted') THEN
    RETURN;
  END IF;

  v_duration := CASE
    WHEN v_call.started_at IS NOT NULL
      AND v_call.ended_at IS NOT NULL
    THEN GREATEST(
      0,
      ROUND(
        EXTRACT(EPOCH FROM (v_call.ended_at - v_call.started_at))
      )::integer
    )
    ELSE 0
  END;

  v_content := jsonb_build_object(
    'callerId', v_call.caller_id,
    'calleeId', v_call.callee_id,
    'status', v_call.status,
    'endReason', v_call.end_reason,
    'durationSeconds', v_duration,
    'mode', COALESCE(v_call.mode, 'audio')
  )::text;

  INSERT INTO public.messages (
    conversation_id,
    sender_id,
    type,
    content,
    call_id
  )
  VALUES (
    v_call.conversation_id,
    v_call.caller_id,
    'call_log',
    v_content,
    v_call.id
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. Function permissions.
-- -----------------------------------------------------------------------------

REVOKE ALL
ON FUNCTION public.start_call(uuid, uuid, text)
FROM PUBLIC, anon;

GRANT EXECUTE
ON FUNCTION public.start_call(uuid, uuid, text)
TO authenticated, service_role;

REVOKE ALL
ON FUNCTION public.start_call(uuid, uuid)
FROM PUBLIC, anon;

GRANT EXECUTE
ON FUNCTION public.start_call(uuid, uuid)
TO authenticated, service_role;

REVOKE ALL
ON FUNCTION public.create_call_log_message(uuid)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE
ON FUNCTION public.create_call_log_message(uuid)
TO service_role;

-- -----------------------------------------------------------------------------
-- 7. Refresh PostgREST schema cache.
-- -----------------------------------------------------------------------------

NOTIFY pgrst, 'reload schema';

-- =============================================================================
-- END
-- =============================================================================

