

-- Durcissement des écritures de la messagerie.
-- À tester en local avant toute mise en production.
begin;

-- 1. Membres : les écritures passent uniquement par les fonctions SECURITY DEFINER.
drop policy if exists "Admins can remove members" on public.conversation_members;
drop policy if exists "Group admins can manage members" on public.conversation_members;
drop policy if exists "Members can delete their own membership" on public.conversation_members;

-- 2. Conversations : création par les fonctions ; seule la photo reste modifiable en direct.
drop policy if exists "Users can create conversations" on public.conversations;
revoke update on public.conversations from anon, authenticated;
grant update (avatar_url) on public.conversations to authenticated;

-- 3. Messages : pas de faux journal d'appel, média dans son propre dossier.
drop policy if exists messages_insert_own_in_conversation on public.messages;
create policy messages_insert_own_in_conversation
on public.messages for insert to authenticated
with check (
  sender_id = (select auth.uid())
  and public.is_conversation_member(conversation_id)
  and not public.conversation_has_block(conversation_id)
  and type in ('text', 'image', 'file', 'audio')
  and (
    type = 'text'
    or media_path like conversation_id::text || '/' || (select auth.uid())::text || '/%'
  )
);

-- Dates fixées par le serveur, réponse limitée à la même conversation.
create or replace function public.messages_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.created_at := now();
  new.edited_at := null;
  new.deleted_at := null;

  if new.reply_to_id is not null and not exists (
    select 1 from public.messages m
    where m.id = new.reply_to_id
      and m.conversation_id = new.conversation_id
  ) then
    raise exception 'invalid_reply';
  end if;

  return new;
end;
$$;

revoke all on function public.messages_before_insert() from public, anon, authenticated;

drop trigger if exists messages_before_insert on public.messages;
create trigger messages_before_insert
before insert on public.messages
for each row execute function public.messages_before_insert();

-- 4. Stockage : envoi dans son propre dossier, aucun remplacement de fichier.
drop policy if exists "Conversation members can update files" on storage.objects;
drop policy if exists "Chat files can be uploaded by conversation members" on storage.objects;
drop policy if exists "Conversation members can upload files" on storage.objects;
drop policy if exists "Conversation members can upload audio" on storage.objects;

create policy "Conversation members can upload files"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'chat-files'
  and public.is_chat_file_member(name)
  and split_part(name, '/', 2) = (select auth.uid())::text
);

create policy "Conversation members can upload audio"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'chat-audio'
  and public.is_chat_audio_member(name)
  and split_part(name, '/', 2) = (select auth.uid())::text
);

commit;

