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
-- Préparation du schéma pour les appels audio/vidéo de groupe.
-- =============================================================================
-- Cette migration ajoute les colonnes nécessaires à public.calls et crée
-- public.call_participants sans modifier le comportement existant des appels
-- privés (fonctions RPC, statuts, colonnes historiques).
-- =============================================================================

-- =============================================================================
-- 1. Colonnes complémentaires sur public.calls
-- =============================================================================

ALTER TABLE public.calls
  ADD COLUMN IF NOT EXISTS initiator_id uuid,
  ADD COLUMN IF NOT EXISTS type text DEFAULT 'private' NOT NULL,
  ADD COLUMN IF NOT EXISTS mode text DEFAULT 'audio' NOT NULL,
  ADD COLUMN IF NOT EXISTS lonely_since_at timestamp with time zone;

-- Type et mode restreints aux valeurs attendues.
ALTER TABLE public.calls
  DROP CONSTRAINT IF EXISTS calls_type_check;

ALTER TABLE public.calls
  ADD CONSTRAINT calls_type_check
  CHECK (type IN ('private', 'group'));

ALTER TABLE public.calls
  DROP CONSTRAINT IF EXISTS calls_mode_check;

ALTER TABLE public.calls
  ADD CONSTRAINT calls_mode_check
  CHECK (mode IN ('audio', 'video'));

-- Clé étrangère optionnelle vers profiles (nullable pour compatibilité
-- avec les appels privés historiques créés avant cette migration).
ALTER TABLE public.calls
  DROP CONSTRAINT IF EXISTS calls_initiator_id_fkey;

ALTER TABLE public.calls
  ADD CONSTRAINT calls_initiator_id_fkey
  FOREIGN KEY (initiator_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- Index de navigation sur les nouvelles colonnes.
CREATE INDEX IF NOT EXISTS calls_initiator_id_idx ON public.calls USING btree (initiator_id);
CREATE INDEX IF NOT EXISTS calls_type_idx ON public.calls USING btree (type);
CREATE INDEX IF NOT EXISTS calls_mode_idx ON public.calls USING btree (mode);

-- =============================================================================
-- 2. Table des participants à un appel
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.call_participants (
  call_id uuid NOT NULL,
  user_id uuid NOT NULL,
  role text DEFAULT 'participant' NOT NULL,
  can_invite boolean DEFAULT false NOT NULL,
  status text DEFAULT 'invited' NOT NULL,
  invited_by uuid,
  invited_at timestamp with time zone DEFAULT now() NOT NULL,
  accepted_at timestamp with time zone,
  joined_at timestamp with time zone,
  left_at timestamp with time zone,
  livekit_identity text,
  livekit_session_id text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT call_participants_role_check
    CHECK (role IN ('organizer', 'participant')),
  CONSTRAINT call_participants_status_check
    CHECK (status IN ('invited', 'accepted', 'joining', 'joined', 'declined', 'missed', 'left'))
);

ALTER TABLE public.call_participants OWNER TO postgres;

-- =============================================================================
-- 3. Clés primaires et étrangères
-- =============================================================================

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'call_participants_pkey'
      AND conrelid = 'public.call_participants'::regclass
  ) THEN
    ALTER TABLE public.call_participants
      ADD CONSTRAINT call_participants_pkey PRIMARY KEY (call_id, user_id);
  END IF;
END
$$;

ALTER TABLE public.call_participants
  DROP CONSTRAINT IF EXISTS call_participants_call_id_fkey;

ALTER TABLE public.call_participants
  ADD CONSTRAINT call_participants_call_id_fkey
  FOREIGN KEY (call_id) REFERENCES public.calls(id) ON DELETE CASCADE;

ALTER TABLE public.call_participants
  DROP CONSTRAINT IF EXISTS call_participants_user_id_fkey;

ALTER TABLE public.call_participants
  ADD CONSTRAINT call_participants_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE public.call_participants
  DROP CONSTRAINT IF EXISTS call_participants_invited_by_fkey;

ALTER TABLE public.call_participants
  ADD CONSTRAINT call_participants_invited_by_fkey
  FOREIGN KEY (invited_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- =============================================================================
-- 4. Contrainte métier : un seul organisateur actif par appel
-- =============================================================================
-- Un organisateur est considéré comme "actif" tant qu'il n'a pas explicitement
-- décliné, manqué ou quitté l'appel. Cet index partiel garantit l'unicité.

CREATE UNIQUE INDEX IF NOT EXISTS call_participants_single_active_organizer_idx
  ON public.call_participants (call_id)
  WHERE role = 'organizer'
    AND status NOT IN ('declined', 'missed', 'left');

-- =============================================================================
-- 5. Index de navigation
-- =============================================================================

CREATE INDEX IF NOT EXISTS call_participants_call_id_idx
  ON public.call_participants USING btree (call_id);

CREATE INDEX IF NOT EXISTS call_participants_user_id_idx
  ON public.call_participants USING btree (user_id);

CREATE INDEX IF NOT EXISTS call_participants_status_idx
  ON public.call_participants USING btree (status);

CREATE INDEX IF NOT EXISTS call_participants_invited_by_idx
  ON public.call_participants USING btree (invited_by);

-- =============================================================================
-- 6. Mise à jour automatique de updated_at
-- =============================================================================

CREATE OR REPLACE FUNCTION public.call_participants_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  new.updated_at := now();
  RETURN new;
END;
$$;

ALTER FUNCTION public.call_participants_set_updated_at() OWNER TO postgres;

DROP TRIGGER IF EXISTS call_participants_updated_at_trigger
  ON public.call_participants;

CREATE TRIGGER call_participants_updated_at_trigger
  BEFORE UPDATE ON public.call_participants
  FOR EACH ROW
  EXECUTE FUNCTION public.call_participants_set_updated_at();

-- =============================================================================
-- 7. Sécurité : RLS activé, pas de politique permissive
-- =============================================================================

ALTER TABLE public.call_participants ENABLE ROW LEVEL SECURITY;

-- Les ALTER DEFAULT PRIVILEGES existants accordent automatiquement ALL sur
-- les nouvelles tables aux rôles authentifiés. Pour call_participants, on
-- révoque explicitement les droits de modification directe aux clients et à
-- public ; seuls service_role et postgres conservent tous les droits.
REVOKE ALL ON TABLE public.call_participants FROM anon;
REVOKE ALL ON TABLE public.call_participants FROM authenticated;
REVOKE ALL ON TABLE public.call_participants FROM public;

-- Lecture seule pour les clients authentifiés (les futures politiques RLS
-- préciseront les lignes visibles ; sans politique explicite, aucune ligne
-- n'est accessible en lecture non plus).
GRANT SELECT ON TABLE public.call_participants TO authenticated;

-- service_role conserve tous les droits pour les Edge Functions / RPC futures.
GRANT ALL ON TABLE public.call_participants TO service_role;

REVOKE ALL ON FUNCTION public.call_participants_set_updated_at() FROM public;
REVOKE ALL ON FUNCTION public.call_participants_set_updated_at() FROM anon;
REVOKE ALL ON FUNCTION public.call_participants_set_updated_at() FROM authenticated;
GRANT ALL ON FUNCTION public.call_participants_set_updated_at() TO service_role;
