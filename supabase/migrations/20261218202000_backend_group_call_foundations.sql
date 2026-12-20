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
-- IMPLÉMENTATION 2 — Fondations backend des appels privés et de groupe.
-- =============================================================================
-- Objectifs :
-- 1. Rendre callee_id nullable pour les appels de groupe sans casser les
--    appels privés.
-- 2. Étoffer la machine à états de public.calls (ajout de 'ongoing').
-- 3. Restreindre les transitions de statut des participants.
-- 4. Créer les RPC groupe : start_group_call, accept_call_invitation,
--    decline_call_invitation, join_call, leave_call, end_call_group,
--    expire_call_invitations, finish_lonely_group_calls.
-- 5. Adapter expire_stale_calls pour ne pas tuer les appels de groupe.
-- 6. Sécuriser les modifications directes de public.calls et ajouter une
--    policy SELECT sur call_participants.
-- 7. Publier call_participants dans supabase_realtime.
-- =============================================================================

-- =============================================================================
-- 1. Adapter public.calls pour les appels de groupe
-- =============================================================================

-- callee_id devient nullable. Pour les appels privés, il reste renseigné et
-- protégé par le trigger protect_call_identity existant. Pour les appels de
-- groupe, il est NULL et l'organisateur est désigné par caller_id/initiator_id.
ALTER TABLE public.calls
  ALTER COLUMN callee_id DROP NOT NULL;

-- Le statut global d'un appel accepte désormais 'ongoing' pour les appels de
-- groupe. Les statuts terminaux et privés existants sont conservés.
ALTER TABLE public.calls
  DROP CONSTRAINT IF EXISTS calls_status_check;

ALTER TABLE public.calls
  ADD CONSTRAINT calls_status_check
  CHECK (status IN ('ringing', 'accepted', 'ongoing', 'declined', 'missed', 'ended', 'failed', 'cancelled', 'busy'));

-- Contrainte métier : un appel privé doit avoir callee_id renseigné ; un appel
-- de groupe doit l'avoir NULL. Cela évite de créer un faux destinataire.
ALTER TABLE public.calls
  DROP CONSTRAINT IF EXISTS calls_callee_required_for_private;

ALTER TABLE public.calls
  ADD CONSTRAINT calls_callee_required_for_private
  CHECK ((type = 'private' AND callee_id IS NOT NULL) OR (type = 'group' AND callee_id IS NULL));

-- Index pour repérer rapidement les appels de groupe sans participant actif.
CREATE INDEX IF NOT EXISTS calls_lonely_since_at_idx
  ON public.calls USING btree (lonely_since_at)
  WHERE lonely_since_at IS NOT NULL;

-- =============================================================================
-- 2. Table de référence des transitions de statut des participants
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.call_participant_status_transitions (
  from_status text NOT NULL,
  to_status text NOT NULL,
  PRIMARY KEY (from_status, to_status)
);

-- Supprime toutes les transitions existantes pour la recréer de manière
-- idempotente.
TRUNCATE public.call_participant_status_transitions;

INSERT INTO public.call_participant_status_transitions (from_status, to_status) VALUES
  ('invited', 'accepted'),
  ('invited', 'declined'),
  ('invited', 'missed'),
  ('invited', 'left'),
  ('accepted', 'joining'),
  ('accepted', 'left'),
  ('joining', 'joined'),
  ('joining', 'left'),
  ('joined', 'left');

-- =============================================================================
-- 3. Helpers PL/pgSQL
-- =============================================================================

-- Vérifie qu'une transition de statut participant est autorisée.
CREATE OR REPLACE FUNCTION public.is_valid_participant_transition(
  p_from text,
  p_to text
) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.call_participant_status_transitions
    WHERE from_status = p_from AND to_status = p_to
  );
$$;

ALTER FUNCTION public.is_valid_participant_transition(text, text) OWNER TO postgres;

-- Retourne true si l'utilisateur donné est membre de la conversation.
-- (Distinct de public.is_conversation_member qui utilise auth.uid()).
CREATE OR REPLACE FUNCTION public.is_conversation_member_for_user(
  p_conversation_id uuid,
  p_user_id uuid
) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.conversation_members
    WHERE conversation_id = p_conversation_id
      AND user_id = p_user_id
  );
$$;

-- Vérifie si un appel de groupe a encore au moins un participant actif
-- (accepted, joining, joined). L'organisateur seul compte comme actif.
CREATE OR REPLACE FUNCTION public.group_call_has_active_participants(
  p_call_id uuid
) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.call_participants
    WHERE call_id = p_call_id
      AND status IN ('accepted', 'joining', 'joined')
  );
$$;

-- Détecte le cas où l'organisateur est seul en "accepted" et que tous les
-- invités ont déjà répondu (décliné, manqué ou parti). Dans ce cas l'appel
-- doit devenir "lonely" pour être terminé automatiquement.
CREATE OR REPLACE FUNCTION public.group_call_should_be_lonely(
  p_call_id uuid
) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.call_participants
    WHERE call_id = p_call_id
      AND role = 'organizer'
      AND status = 'accepted'
  )
  AND NOT EXISTS (
    SELECT 1
    FROM public.call_participants
    WHERE call_id = p_call_id
      AND role = 'participant'
      AND status IN ('invited', 'accepted', 'joining', 'joined')
  );
$$;

-- Vérifie si un participant est l'organisateur actif d'un appel.
CREATE OR REPLACE FUNCTION public.is_call_organizer(
  p_call_id uuid,
  p_user_id uuid
) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.call_participants
    WHERE call_id = p_call_id
      AND user_id = p_user_id
      AND role = 'organizer'
      AND status NOT IN ('declined', 'missed', 'left')
  );
$$;

-- =============================================================================
-- 4. RPC groupe
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Démarrer un appel de groupe dans une conversation.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.start_group_call(
  p_conversation_id uuid,
  p_mode text,
  p_invitee_ids uuid[]
)
RETURNS public.calls
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
declare
  v_user_id uuid := auth.uid();
  v_call public.calls%rowtype;
  v_invitee_id uuid;
  v_existing_call public.calls%rowtype;
begin
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  if p_mode is null or p_mode not in ('audio', 'video') then
    raise exception 'invalid_mode';
  end if;

  if p_invitee_ids is null or array_length(p_invitee_ids, 1) is null then
    raise exception 'no_invitees';
  end if;

  if not public.is_conversation_member_for_user(p_conversation_id, v_user_id) then
    raise exception 'forbidden';
  end if;

  -- Verrou conversationnel : un seul appel en préparation à la fois.
  select *
  into v_existing_call
  from public.calls
  where conversation_id = p_conversation_id
    and status in ('ringing', 'accepted', 'ongoing')
  for update;

  if found then
    raise exception 'call_already_active';
  end if;

  -- Vérifier que l'organisateur n'a pas déjà un appel actif ailleurs.
  if exists (
    select 1
    from public.calls
    where caller_id = v_user_id
      and status in ('ringing', 'accepted', 'ongoing')
  ) then
    raise exception 'user_already_in_call';
  end if;

  -- Vérifier que chaque invité est membre de la conversation.
  foreach v_invitee_id in array p_invitee_ids
  loop
    if v_invitee_id = v_user_id then
      raise exception 'cannot_invite_yourself';
    end if;

    if not public.is_conversation_member_for_user(p_conversation_id, v_invitee_id) then
      raise exception 'invitee_not_member';
    end if;
  end loop;

  -- Créer l'appel global. Pour un groupe, callee_id est NULL.
  insert into public.calls (
    conversation_id,
    caller_id,
    callee_id,
    status,
    type,
    mode,
    initiator_id
  )
  values (
    p_conversation_id,
    v_user_id,
    null,
    'ringing',
    'group',
    p_mode,
    v_user_id
  )
  returning * into v_call;

  -- Créer l'organisateur en "accepted" (pas encore connecté à LiveKit).
  -- Le passage à "joining" puis "joined" se fera via join_call / webhook.
  insert into public.call_participants (
    call_id,
    user_id,
    role,
    can_invite,
    status,
    accepted_at
  )
  values (
    v_call.id,
    v_user_id,
    'organizer',
    true,
    'accepted',
    now()
  );

  -- Créer les invitations.
  foreach v_invitee_id in array p_invitee_ids
  loop
    insert into public.call_participants (
      call_id,
      user_id,
      role,
      can_invite,
      status,
      invited_by
    )
    values (
      v_call.id,
      v_invitee_id,
      'participant',
      false,
      'invited',
      v_user_id
    );
  end loop;

  return v_call;
end;
$$;

ALTER FUNCTION public.start_group_call(uuid, text, uuid[]) OWNER TO postgres;

-- -----------------------------------------------------------------------------
-- Accepter une invitation à un appel de groupe.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.accept_call_invitation(
  p_call_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
declare
  v_user_id uuid := auth.uid();
  v_participant public.call_participants%rowtype;
  v_call public.calls%rowtype;
begin
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  select *
  into v_call
  from public.calls
  where id = p_call_id
  for update;

  if not found then
    raise exception 'call_not_found';
  end if;

  if v_call.type <> 'group' then
    raise exception 'use_update_call_status_for_private';
  end if;

  select *
  into v_participant
  from public.call_participants
  where call_id = p_call_id
    and user_id = v_user_id
  for update;

  if not found then
    raise exception 'not_invited';
  end if;

  if v_participant.status <> 'invited' then
    raise exception 'invitation_already_handled';
  end if;

  -- L'utilisateur doit toujours être membre de la conversation.
  if not public.is_conversation_member_for_user(v_call.conversation_id, v_user_id) then
    raise exception 'forbidden';
  end if;

  update public.call_participants
  set status = 'accepted',
      accepted_at = now(),
      updated_at = now()
  where call_id = p_call_id
    and user_id = v_user_id;

  -- Faire évoluer le statut global de l'appel si nécessaire.
  -- On reste en "accepted" jusqu'à ce qu'un participant passe réellement en
  -- connexion (join_call -> ongoing).
  if v_call.status = 'ringing' then
    update public.calls
    set status = 'accepted',
        lonely_since_at = null
    where id = p_call_id;
  end if;
end;
$$;

ALTER FUNCTION public.accept_call_invitation(uuid) OWNER TO postgres;

-- -----------------------------------------------------------------------------
-- Rejoindre un appel de groupe (passage accepted -> joining).
-- Le passage joining -> joined sera réservé au mécanisme serveur fiable
-- (webhook LiveKit) ; cette RPC frontend ne prétend pas confirmer une
-- connexion média réelle.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.join_call(
  p_call_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
declare
  v_user_id uuid := auth.uid();
  v_participant public.call_participants%rowtype;
  v_call public.calls%rowtype;
begin
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  select *
  into v_call
  from public.calls
  where id = p_call_id
  for update;

  if not found then
    raise exception 'call_not_found';
  end if;

  if v_call.type <> 'group' then
    raise exception 'use_update_call_status_for_private';
  end if;

  if v_call.status in ('declined', 'missed', 'ended', 'failed', 'cancelled', 'busy') then
    raise exception 'call_already_finished';
  end if;

  if not public.is_conversation_member_for_user(v_call.conversation_id, v_user_id) then
    raise exception 'forbidden';
  end if;

  select *
  into v_participant
  from public.call_participants
  where call_id = p_call_id
    and user_id = v_user_id
  for update;

  if not found then
    raise exception 'not_a_participant';
  end if;

  if v_participant.status <> 'accepted' then
    raise exception 'cannot_join_from_status';
  end if;

  update public.call_participants
  set status = 'joining',
      updated_at = now()
  where call_id = p_call_id
    and user_id = v_user_id;

  -- Le premier participant à entrer en connexion passe l'appel en ongoing.
  if v_call.status in ('ringing', 'accepted') then
    update public.calls
    set status = 'ongoing',
        started_at = coalesce(started_at, now()),
        lonely_since_at = null
    where id = p_call_id;
  end if;
end;
$$;

ALTER FUNCTION public.join_call(uuid) OWNER TO postgres;

-- -----------------------------------------------------------------------------
-- Refuser une invitation à un appel de groupe.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.decline_call_invitation(
  p_call_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
declare
  v_user_id uuid := auth.uid();
  v_participant public.call_participants%rowtype;
  v_call public.calls%rowtype;
begin
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  select *
  into v_call
  from public.calls
  where id = p_call_id
  for update;

  if not found then
    raise exception 'call_not_found';
  end if;

  if v_call.type <> 'group' then
    raise exception 'use_update_call_status_for_private';
  end if;

  select *
  into v_participant
  from public.call_participants
  where call_id = p_call_id
    and user_id = v_user_id
  for update;

  if not found then
    raise exception 'not_invited';
  end if;

  if v_participant.status not in ('invited', 'accepted') then
    raise exception 'invitation_already_handled';
  end if;

  update public.call_participants
  set status = 'declined',
      left_at = now(),
      updated_at = now()
  where call_id = p_call_id
    and user_id = v_user_id;

  -- Si plus personne d'actif, ou si l'organisateur est seul "accepted" sans
  -- invité restant, l'appel devient "lonely".
  if not public.group_call_has_active_participants(p_call_id)
     or public.group_call_should_be_lonely(p_call_id) then
    update public.calls
    set lonely_since_at = coalesce(lonely_since_at, now())
    where id = p_call_id;
  end if;
end;
$$;

ALTER FUNCTION public.decline_call_invitation(uuid) OWNER TO postgres;

-- -----------------------------------------------------------------------------
-- Quitter un appel de groupe (son propre départ).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.leave_call(
  p_call_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
declare
  v_user_id uuid := auth.uid();
  v_participant public.call_participants%rowtype;
  v_call public.calls%rowtype;
begin
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  select *
  into v_call
  from public.calls
  where id = p_call_id
  for update;

  if not found then
    raise exception 'call_not_found';
  end if;

  if v_call.type <> 'group' then
    raise exception 'use_end_call_for_private';
  end if;

  if v_call.status in ('declined', 'missed', 'ended', 'failed', 'cancelled', 'busy') then
    return;
  end if;

  select *
  into v_participant
  from public.call_participants
  where call_id = p_call_id
    and user_id = v_user_id
  for update;

  if not found then
    raise exception 'not_a_participant';
  end if;

  if v_participant.status not in ('accepted', 'joining', 'joined') then
    return;
  end if;

  update public.call_participants
  set status = 'left',
      left_at = now(),
      updated_at = now()
  where call_id = p_call_id
    and user_id = v_user_id;

  -- Si plus personne d'actif, ou si l'organisateur est seul "accepted" sans
  -- invité restant, l'appel devient "lonely".
  if not public.group_call_has_active_participants(p_call_id)
     or public.group_call_should_be_lonely(p_call_id) then
    update public.calls
    set lonely_since_at = coalesce(lonely_since_at, now())
    where id = p_call_id;
  end if;
end;
$$;

ALTER FUNCTION public.leave_call(uuid) OWNER TO postgres;

-- -----------------------------------------------------------------------------
-- Terminer un appel de groupe (organisateur uniquement).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.end_call_group(
  p_call_id uuid,
  p_end_reason text default 'hangup'
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
declare
  v_user_id uuid := auth.uid();
  v_call public.calls%rowtype;
begin
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  select *
  into v_call
  from public.calls
  where id = p_call_id
  for update;

  if not found then
    raise exception 'call_not_found';
  end if;

  if v_call.type <> 'group' then
    raise exception 'use_end_call_for_private';
  end if;

  if not exists (
    select 1
    from public.call_participants
    where call_id = p_call_id
      and user_id = v_user_id
      and role = 'organizer'
      and status not in ('declined', 'missed', 'left')
  ) then
    raise exception 'forbidden';
  end if;

  if v_call.status in ('declined', 'missed', 'ended', 'failed', 'cancelled', 'busy') then
    return;
  end if;

  if p_end_reason is not null
     and p_end_reason not in ('hangup', 'missed', 'cancelled', 'declined', 'busy', 'network', 'timeout') then
    raise exception 'invalid_end_reason';
  end if;

  -- Marquer tous les participants encore actifs comme ayant quitté.
  update public.call_participants
  set status = 'left',
      left_at = coalesce(left_at, now()),
      updated_at = now()
  where call_id = p_call_id
    and status in ('accepted', 'joining', 'joined');

  -- Les invitations en attente sont marquées comme manquées.
  update public.call_participants
  set status = 'missed',
      left_at = coalesce(left_at, now()),
      updated_at = now()
  where call_id = p_call_id
    and status = 'invited';

  update public.calls
  set status = 'ended',
      end_reason = coalesce(p_end_reason, 'hangup'),
      ended_at = now(),
      lonely_since_at = null
  where id = p_call_id;

  -- Créer le message call_log de manière idempotente.
  perform public.create_call_log_message(p_call_id);
end;
$$;

ALTER FUNCTION public.end_call_group(uuid, text) OWNER TO postgres;

-- Révoquer le privilège hérité qui permet à authenticated d'exécuter directement
-- la fonction trigger. Le trigger est déclenché automatiquement par PostgreSQL.
REVOKE ALL ON FUNCTION public.protect_call_identity() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.protect_call_identity() TO service_role;

-- -----------------------------------------------------------------------------
-- Expirer les invitations individuelles non acceptées.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.expire_call_invitations(
  p_max_age interval default interval '60 seconds'
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
declare
  v_updated integer;
begin
  update public.call_participants
  set status = 'missed',
      left_at = coalesce(left_at, now()),
      updated_at = now()
  where status = 'invited'
    and invited_at < now() - p_max_age;

  get diagnostics v_updated = row_count;

  -- Mettre à jour les appels de groupe devenus "lonely".
  update public.calls c
  set lonely_since_at = coalesce(c.lonely_since_at, now())
  where c.type = 'group'
    and c.status in ('ringing', 'accepted', 'ongoing')
    and (
      not exists (
        select 1
        from public.call_participants cp
        where cp.call_id = c.id
          and cp.status in ('accepted', 'joining', 'joined')
      )
      or public.group_call_should_be_lonely(c.id)
    )
    and c.lonely_since_at is null;

  return v_updated;
end;
$$;

ALTER FUNCTION public.expire_call_invitations(interval) OWNER TO postgres;

-- -----------------------------------------------------------------------------
-- Terminer automatiquement les appels de groupe vides depuis trop longtemps.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.finish_lonely_group_calls(
  p_lonely_threshold interval default interval '30 seconds'
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
declare
  v_updated integer;
  v_call_id uuid;
begin
  -- Terminer les appels de groupe vides et générer les call_log idempotents.
  v_updated := 0;
  for v_call_id in
    update public.calls
    set status = 'ended',
        end_reason = coalesce(end_reason, 'hangup'),
        ended_at = now(),
        lonely_since_at = null
    where type = 'group'
      and status in ('ringing', 'accepted', 'ongoing')
      and lonely_since_at is not null
      and lonely_since_at < now() - p_lonely_threshold
    returning id
  loop
    perform public.create_call_log_message(v_call_id);
    v_updated := v_updated + 1;
  end loop;

  return v_updated;
end;
$$;

ALTER FUNCTION public.finish_lonely_group_calls(interval) OWNER TO postgres;

-- -----------------------------------------------------------------------------
-- Planification automatique des nettoyages d'appels de groupe.
-- Les fonctions expire_call_invitations et finish_lonely_group_calls sont
-- réservées à service_role. cron.schedule s'exécute avec les privilèges du
-- propriétaire de la migration (postgres), donc les jobs peuvent appeler ces
-- fonctions malgré les REVOKE sur authenticated/public/anon.
-- cron.schedule est idempotent : un job de même nom est remplacé.
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_extension WHERE extname = 'pg_cron'
  ) THEN
    -- Expirer les invitations non acceptées toutes les 15 secondes.
    PERFORM cron.schedule(
      'expire-call-invitations',
      '15 seconds',
      $job$SELECT public.expire_call_invitations(interval '60 seconds');$job$
    );

    -- Terminer les appels de groupe vides depuis 30 s toutes les 15 secondes.
    PERFORM cron.schedule(
      'finish-lonely-group-calls',
      '15 seconds',
      $job$SELECT public.finish_lonely_group_calls(interval '30 seconds');$job$
    );
  END IF;
END
$$;

-- =============================================================================
-- 5. Adapter les fonctions existantes
-- =============================================================================

-- -----------------------------------------------------------------------------
-- expire_stale_calls : ne touche plus qu'aux appels privés.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.expire_stale_calls()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
declare
  v_updated integer;
begin
  update public.calls
  set
    status = 'missed',
    end_reason = coalesce(end_reason, 'timeout'),
    ended_at = coalesce(ended_at, now())
  where
    type = 'private'
    and status = 'ringing'
    and created_at < now() - interval '45 seconds';

  get diagnostics v_updated = row_count;

  return v_updated;
end;
$$;

-- -----------------------------------------------------------------------------
-- create_call_log_message : compatibilité privé/groupe.
-- -----------------------------------------------------------------------------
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
      'participants', v_participants
    )::text;
  else
    v_content := jsonb_build_object(
      'callerId', v_call.caller_id,
      'calleeId', v_call.callee_id,
      'type', v_call.type,
      'status', v_call.status,
      'endReason', v_call.end_reason,
      'durationSeconds', v_duration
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
-- 6. Sécurité : durcir public.calls et call_participants
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Renforcer le trigger protect_call_identity existant pour interdire la
-- modification des champs d'identité/initialisation de l'appel (type, mode,
-- initiator_id). Seuls les champs d'état (status, started_at, ended_at,
-- end_reason, lonely_since_at) peuvent évoluer, sous le contrôle des RPC et
-- des politiques RLS existantes.
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.protect_call_identity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.conversation_id IS DISTINCT FROM OLD.conversation_id
       OR NEW.caller_id IS DISTINCT FROM OLD.caller_id
       OR NEW.callee_id IS DISTINCT FROM OLD.callee_id
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
       OR NEW.type IS DISTINCT FROM OLD.type
       OR NEW.mode IS DISTINCT FROM OLD.mode
       OR NEW.initiator_id IS DISTINCT FROM OLD.initiator_id
    THEN
        RAISE EXCEPTION 'Call identity fields cannot be modified';
    END IF;

    RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- RLS policy SELECT sur call_participants : un participant ne voit que les
-- lignes des appels auxquels il participe (directement ou via conversation).
-- -----------------------------------------------------------------------------


DROP POLICY IF EXISTS "Participants can view their call participants" ON public.call_participants;

CREATE POLICY "Participants can view their call participants"
  ON public.call_participants
  FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR exists (
      select 1
      from public.calls c
      join public.conversation_members cm
        on cm.conversation_id = c.conversation_id
      where c.id = call_participants.call_id
        and cm.user_id = auth.uid()
    )
  );


-- Publier call_participants dans supabase_realtime.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'call_participants'
  ) THEN
    ALTER PUBLICATION supabase_realtime
    ADD TABLE public.call_participants;
  END IF;
END
$$;

-- =============================================================================
-- 7. Privilèges
-- =============================================================================

-- Les nouvelles RPC publiques sont exécutables par les clients authentifiés.
-- Sécuriser les RPC de gestion des appels de groupe.
REVOKE ALL ON FUNCTION public.start_group_call(uuid, text, uuid[])
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.accept_call_invitation(uuid)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.decline_call_invitation(uuid)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.join_call(uuid)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.leave_call(uuid)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.end_call_group(uuid, text)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.start_group_call(uuid, text, uuid[])
TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.accept_call_invitation(uuid)
TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.decline_call_invitation(uuid)
TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.join_call(uuid)
TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.leave_call(uuid)
TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.end_call_group(uuid, text)
TO authenticated, service_role;

-- Fonctions serveur/cron uniquement : aucun client authentifié ne doit pouvoir
-- forcer l'expiration ou la fin massive des appels de groupe.
REVOKE ALL ON FUNCTION public.expire_call_invitations(interval) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_call_invitations(interval) TO service_role;

REVOKE ALL ON FUNCTION public.finish_lonely_group_calls(interval) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_lonely_group_calls(interval) TO service_role;

-- Révoquer les droits d'exécution sur les helpers internes.
REVOKE ALL ON FUNCTION public.is_valid_participant_transition(text, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_valid_participant_transition(text, text) TO service_role;

REVOKE ALL ON FUNCTION public.is_conversation_member_for_user(uuid, uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_conversation_member_for_user(uuid, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.group_call_has_active_participants(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.group_call_has_active_participants(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.group_call_should_be_lonely(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.group_call_should_be_lonely(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.is_call_organizer(uuid, uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_call_organizer(uuid, uuid) TO service_role;

-- La création de call_log est réservée aux mécanismes serveur (RPC de fin
-- d'appel, cron). Les clients ne doivent pas pouvoir injecter de log d'appel
-- arbitraire dans une conversation.
REVOKE ALL ON FUNCTION public.create_call_log_message(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_call_log_message(uuid) TO service_role;



-- Assurer que service_role peut toujours tout faire sur calls et participants.
GRANT ALL ON TABLE public.calls TO service_role;
GRANT ALL ON TABLE public.call_participants TO service_role;

-- call_participant_status_transitions n'est modifiable que par postgres/service_role.
ALTER TABLE public.call_participant_status_transitions OWNER TO postgres;
GRANT SELECT ON TABLE public.call_participant_status_transitions TO authenticated;
GRANT ALL ON TABLE public.call_participant_status_transitions TO service_role;
