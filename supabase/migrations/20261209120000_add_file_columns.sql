-- Migration modifiée localement pour corriger db reset. Déjà appliquée en prod, ne pas rejouer.
SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


-- =============================================================================
-- 1. Colonnnes pour les fichiers joints
-- =============================================================================

ALTER TABLE "public"."messages"
  ADD COLUMN IF NOT EXISTS "file_name" "text",
  ADD COLUMN IF NOT EXISTS "file_size" bigint;


-- =============================================================================
-- 2. Mise à jour des contraintes pour accepter le type 'file'
-- =============================================================================

ALTER TABLE "public"."messages"
  DROP CONSTRAINT IF EXISTS "messages_type_check";

ALTER TABLE "public"."messages"
  ADD CONSTRAINT "messages_type_check"
  CHECK ("type" = ANY (ARRAY['text'::"text", 'image'::"text", 'file'::"text"]));


-- =============================================================================
-- 3. Mise à jour de la contrainte de contenu pour inclure les fichiers
-- =============================================================================

ALTER TABLE "public"."messages"
  DROP CONSTRAINT IF EXISTS "messages_content_valid";

ALTER TABLE "public"."messages"
  ADD CONSTRAINT "messages_content_valid" CHECK ((
    ("deleted_at" IS NOT NULL)
    OR (
      ("type" = 'text'::"text")
      AND ("content" IS NOT NULL)
      AND ((char_length(btrim("content")) >= 1) AND (char_length(btrim("content")) <= 5000))
      AND ("media_path" IS NULL)
      AND ("file_name" IS NULL)
      AND ("file_size" IS NULL)
    )
    OR (
      ("type" = 'image'::"text")
      AND ("media_path" IS NOT NULL)
      AND ("file_name" IS NULL)
      AND ("file_size" IS NULL)
    )
    OR (
      ("type" = 'file'::"text")
      AND ("media_path" IS NOT NULL)
      AND ("file_name" IS NOT NULL)
      AND ("file_size" IS NOT NULL)
      AND ("content" IS NULL)
    )
  ));


-- =============================================================================
-- 4. Bucket pour les fichiers de conversation (lecture restreinte, écriture membre)
-- =============================================================================

INSERT INTO storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
VALUES (
  'chat-files',
  'chat-files',
  false,
  10485760,
  ARRAY['application/pdf', 'text/plain']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 10485760,
  allowed_mime_types = ARRAY['application/pdf', 'text/plain'];


-- Vérifie que le fichier appartient bien à une conversation dont l'utilisateur est membre.
-- Le nom attendu est "<conversation_id>/<sender_id>/<file_id>.<ext>".
CREATE OR REPLACE FUNCTION "public"."is_chat_file_member"("p_name" "text") RETURNS boolean
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO 'public'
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


ALTER FUNCTION "public"."is_chat_file_member"("p_name" "text") OWNER TO "postgres";


-- Les membres de la conversation peuvent lire les fichiers.
CREATE POLICY "Conversation members can read files"
  ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'chat-files' AND public.is_chat_file_member(name));


-- Les membres peuvent uploader des fichiers dans leurs conversations.
CREATE POLICY "Conversation members can upload files"
  ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'chat-files' AND public.is_chat_file_member(name));


-- Les membres peuvent remplacer un fichier (même conversation).
CREATE POLICY "Conversation members can update files"
  ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'chat-files' AND public.is_chat_file_member(name))
  WITH CHECK (bucket_id = 'chat-files' AND public.is_chat_file_member(name));


-- Seul l'expéditeur peut supprimer son fichier.
CREATE POLICY "Senders can delete their files"
  ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'chat-files'
    AND public.is_chat_file_member(name)
    AND split_part(name, '/', 2)::uuid = auth.uid()
  );


GRANT ALL ON FUNCTION "public"."is_chat_file_member"("p_name" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."is_chat_file_member"("p_name" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_chat_file_member"("p_name" "text") TO "service_role";
