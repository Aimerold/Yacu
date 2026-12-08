-- Ajouter les colonnes pour les messages audio
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS audio_duration_ms int4,
  ADD COLUMN IF NOT EXISTS audio_waveform int4[];

-- Mettre à jour le type pour accepter 'audio'
ALTER TABLE public.messages
  DROP CONSTRAINT IF EXISTS messages_type_check;

ALTER TABLE public.messages
  ADD CONSTRAINT messages_type_check
  CHECK (type IN ('text', 'image', 'file', 'audio'));

-- Mettre à jour la contrainte de validation
ALTER TABLE public.messages
  DROP CONSTRAINT IF EXISTS messages_content_valid;

ALTER TABLE public.messages
  ADD CONSTRAINT messages_content_valid CHECK ((
    (deleted_at IS NOT NULL)
    OR (type = 'text' AND content IS NOT NULL AND media_path IS NULL AND file_name IS NULL AND file_size IS NULL AND audio_duration_ms IS NULL)
    OR (type = 'image' AND media_path IS NOT NULL AND file_name IS NULL AND file_size IS NULL AND audio_duration_ms IS NULL)
    OR (type = 'file' AND media_path IS NOT NULL AND file_name IS NOT NULL AND file_size IS NOT NULL AND audio_duration_ms IS NULL)
    OR (type = 'audio' AND media_path IS NOT NULL AND audio_duration_ms IS NOT NULL AND file_name IS NULL AND file_size IS NULL)
  ));

-- Bucket pour les messages audio
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'chat-audio',
  'chat-audio',
  false,
  5242880, -- 5 Mo
  ARRAY['audio/m4a', 'audio/mp4', 'audio/aac', 'audio/mpeg', 'audio/webm']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = ARRAY['audio/m4a', 'audio/mp4', 'audio/aac', 'audio/mpeg', 'audio/webm'];

-- Fonction pour vérifier l'appartenance à la conversation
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

-- Politiques RLS
CREATE POLICY "Conversation members can read audio"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'chat-audio' AND public.is_chat_audio_member(name));

CREATE POLICY "Conversation members can upload audio"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'chat-audio' AND public.is_chat_audio_member(name));

CREATE POLICY "Senders can delete their audio"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'chat-audio'
    AND public.is_chat_audio_member(name)
    AND split_part(name, '/', 2)::uuid = auth.uid()
  );
