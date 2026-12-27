-- =============================================================================
-- SEC-3.1 : restauration des verrous FOR UPDATE dans le state machine des appels
-- =============================================================================
-- Problème : les fonctions end_call et update_call_status ont perdu leur
-- verrouillage ligne (FOR UPDATE) lors de la migration
-- 20261221150000_block_private_rpcs_for_group_calls.sql, qui a ajouté les
-- contrôles de rejet des appels de groupe mais a remplacé la définition
-- complète sans conserver le FOR UPDATE.
--
-- Impact : deux transactions concurrentes peuvent lire le même appel en
-- ringing, décider toutes les deux qu'une transition est valide, et la
-- dernière écraser la première. Cela permet notamment d'écraser un appel
-- déjà accepté par missed/declined/busy, ou d'accepter deux fois le même
-- appel.
--
-- Cette migration restaure FOR UPDATE sans modifier le comportement
-- fonctionnel ni les protections existantes (auth, appartenance, transitions,
-- raisons de fin, rejet des appels de groupe).
-- =============================================================================

-- =============================================================================
-- 1. end_call : verrouillage concurentiel + rejet des appels de groupe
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

  -- Verrouillage de la ligne pour éviter les courses critiques avec
  -- update_call_status (acceptation) ou un autre appel concurrent.
  select * into v_call
  from public.calls
  where id = p_call_id
  for update;

  if not found then
    raise exception 'call_not_found';
  end if;

  -- Les appels de groupe doivent utiliser les fonctions dédiées.
  if v_call.type = 'group' then
    raise exception 'use_group_call_functions';
  end if;

  if v_call.caller_id <> v_user_id and v_call.callee_id <> v_user_id then
    raise exception 'forbidden';
  end if;

  -- Idempotence : l'appel est déjà terminé
  if v_call.status in ('declined', 'missed', 'ended', 'failed', 'cancelled', 'busy') then
    return;
  end if;

  -- Un appel déjà accepté ne peut être écrasé que par une fin d'appel
  -- légitime (ended ou failed).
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
-- 2. update_call_status : verrouillage concurentiel + rejet des appels de groupe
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

  -- Verrouillage de la ligne pour éviter les courses critiques avec end_call.
  select * into v_call
  from public.calls
  where id = p_call_id
  for update;

  if not found then
    raise exception 'call_not_found';
  end if;

  -- Les appels de groupe doivent utiliser les fonctions dédiées.
  if v_call.type = 'group' then
    raise exception 'use_group_call_functions';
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
-- 3. Droits inchangés
-- =============================================================================
-- Les droits actuels sont préservés ; cette migration ne modifie pas les
-- privilèges. Les fonctions restent exécutables par authenticated et
-- service_role comme avant.
