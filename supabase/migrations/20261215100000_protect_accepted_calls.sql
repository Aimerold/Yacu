-- =============================================================================
-- Protection des appels déjà acceptés contre les transitions invalides.
-- =============================================================================
-- Problème : end_call() peut être appelé en concurrence avec l'acceptation
-- d'un appel (par exemple le timeout client de 45 s côté appelant). Sans
-- protection, un appel déjà accepté peut être écrasé par 'missed', 'declined',
-- 'cancelled' ou 'busy'.
-- =============================================================================

-- =============================================================================
-- 1. end_call : protection de l'état accepted + verrouillage concurentiel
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

  -- Verrouillage de la ligne pour éviter les courses critiques avec
  -- update_call_status (acceptation) ou un autre appel concurrent.
  select * into v_call
  from public.calls
  where id = p_call_id
  for update;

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

  -- Protection principale : un appel déjà accepté ne peut être écrasé que
  -- par une fin d'appel légitime (ended ou failed).
  if v_call.status = 'accepted' and p_status not in ('ended', 'failed') then
    raise exception 'call_already_accepted';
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
-- 2. update_call_status : protection contre les doubles acceptations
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

  -- Verrouillage de la ligne pour éviter les courses critiques avec end_call.
  select * into v_call
  from public.calls
  where id = p_call_id
  for update;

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
    -- Un appel déjà accepté ne peut pas être accepté une seconde fois.
    if v_call.status = 'accepted' then
      raise exception 'call_already_accepted';
    end if;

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
-- 3. Droits
-- =============================================================================

REVOKE ALL ON FUNCTION public.end_call(uuid, text, text) FROM public;
GRANT ALL ON FUNCTION public.end_call(uuid, text, text) TO authenticated;
GRANT ALL ON FUNCTION public.end_call(uuid, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.update_call_status(uuid, text) FROM public;
GRANT ALL ON FUNCTION public.update_call_status(uuid, text) TO authenticated;
GRANT ALL ON FUNCTION public.update_call_status(uuid, text) TO service_role;
