-- =============================================================================
-- Correction de la race condition sur l'acceptation d'un appel.
-- =============================================================================
-- Contexte : l'appelant dispose d'un timeout client de 45 s. Si le callee
-- accepte l'appel mais que l'evenement Realtime n'a pas encore atteint le
-- caller, le timeout expire et le caller appelle end_call('missed', 'timeout').
-- Sans protection, cet appel ecrase le statut 'accepted' par 'missed'.
-- =============================================================================

-- =============================================================================
-- 1. end_call : protection contre l'ecrasement d'un appel deja accepte
-- =============================================================================

create or replace function public.end_call(
  p_call_id uuid,
  p_status text,
  p_end_reason text default null
)
returns void
language plpgsql
security definer
set search_path to ''
as $$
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

  -- Idempotence : l'appel est deja termine
  if v_call.status in ('declined', 'missed', 'ended', 'failed', 'cancelled', 'busy') then
    return;
  end if;

  -- Un appel deja accepte ne peut pas redevenir manque, decline ou annule.
  -- Seules les fins d'appel (ended, failed) sont autorisees depuis 'accepted'.
  if v_call.status = 'accepted' and p_status not in ('ended', 'failed') then
    raise exception 'call_already_accepted';
  end if;

  -- Seul le statut 'accepted' doit passer par update_call_status
  if p_status = 'accepted' then
    raise exception 'use_update_call_status_for_accepted';
  end if;

  -- Seul le destinataire peut decliner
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

  -- Valeurs par defaut coherentes avec le statut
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

  -- Creer le message call_log une seule fois
  perform public.create_call_log_message(p_call_id);
end;
$$;

-- =============================================================================
-- 2. update_call_status : defense secondaire contre la double acceptation
-- =============================================================================

create or replace function public.update_call_status(
  p_call_id uuid,
  p_new_status text
)
returns void
language plpgsql
security definer
set search_path to ''
as $$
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
    -- Un appel deja accepte ne peut pas etre reaccepte (evite que started_at
    -- soit ecrase par une double acceptation et que le minuteur redemarre).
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
