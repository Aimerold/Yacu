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


-- Colonne de réponse aux messages (reply).
ALTER TABLE "public"."messages"
  ADD COLUMN IF NOT EXISTS "reply_to_id" "uuid";


-- Clé étrangère vers le message original, avec ON DELETE SET NULL.
ALTER TABLE "public"."messages"
  DROP CONSTRAINT IF EXISTS "messages_reply_to_id_fkey";

ALTER TABLE "public"."messages"
  ADD CONSTRAINT "messages_reply_to_id_fkey"
  FOREIGN KEY ("reply_to_id") REFERENCES "public"."messages"("id")
  ON DELETE SET NULL;


-- Index pour accélérer la récupération des réponses d'un message.
CREATE INDEX IF NOT EXISTS "messages_reply_to_id_idx"
  ON "public"."messages" USING "btree" ("reply_to_id");
