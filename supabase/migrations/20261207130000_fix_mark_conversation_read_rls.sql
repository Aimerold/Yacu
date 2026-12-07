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
-- CORRECTION : badge de messages non lus qui persiste / augmente
-- =============================================================================
--
-- Problème : la fonction `mark_conversation_read` était définie en
-- SECURITY INVOKER (comportement par défaut). Or la table
-- `conversation_members` a RLS activé et aucune politique UPDATE ne
-- permet à un membre lambda de modifier sa propre ligne.
--
-- Conséquence : l'UPDATE à l'intérieur de `mark_conversation_read` affectait
-- 0 ligne sans lever d'erreur. `last_read_at` n'était jamais mis à jour, donc
-- `get_conversation_overview` continuait à compter tous les messages reçus
-- comme non lus. D'où le badge figé et l'incrément à chaque nouveau message.
--
-- Correction : passer la fonction en SECURITY DEFINER, comme les autres
-- fonctions métier (`get_group_members`, `promote_to_admin`, etc.).
-- La fonction ne met à jour que la ligne `user_id = auth.uid()`, ce qui
-- reste donc strictement limité au membre connecté.

CREATE OR REPLACE FUNCTION "public"."mark_conversation_read"("p_conversation_id" "uuid") RETURNS "void"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  update public.conversation_members
  set last_read_at = now(),
      last_delivered_at = now()
  where conversation_id = p_conversation_id
    and user_id = auth.uid();
$$;


ALTER FUNCTION "public"."mark_conversation_read"("p_conversation_id" "uuid") OWNER TO "postgres";


-- Ré-appliquer les grants au cas où le remplacement les aurait fait sauter.
REVOKE ALL ON FUNCTION "public"."mark_conversation_read"("p_conversation_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."mark_conversation_read"("p_conversation_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."mark_conversation_read"("p_conversation_id" "uuid") TO "service_role";
