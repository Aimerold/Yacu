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

-- ============================================================================
-- Correction : la fonction is_chat_audio_member attendait un chemin à 2
-- segments (<conversation>/<sender>.<ext>) alors que l'application stocke
-- les fichiers audio sur 3 segments (<conversation>/<sender>/<audio>.<ext>),
-- comme les images et les fichiers. L'upload échouait donc avec une violation
-- RLS, interprétée à tort comme une erreur de permission par le client.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_chat_audio_member(p_name text)
RETURNS boolean
LANGUAGE sql SECURITY DEFINER
SET search_path TO 'public'
AS $$
  select exists (
    select 1
    from public.conversation_members cm
    where cm.user_id = auth.uid()
      and cm.conversation_id = (
        case
          when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]+$'
          then split_part(p_name, '/', 1)::uuid
          else null::uuid
        end
      )
  );
$$;

GRANT ALL ON FUNCTION public.is_chat_audio_member(text) TO anon;
GRANT ALL ON FUNCTION public.is_chat_audio_member(text) TO authenticated;
GRANT ALL ON FUNCTION public.is_chat_audio_member(text) TO service_role;
