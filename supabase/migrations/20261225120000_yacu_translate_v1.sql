


-- Yacu Translate V1
-- Cache des traductions et préférences par conversation.

begin;

-- =========================================================
-- 1. CACHE SERVEUR DES TRADUCTIONS
-- =========================================================

create table public.message_translations (
  id uuid primary key default gen_random_uuid(),

  message_id uuid not null
    references public.messages(id) on delete cascade,

  target_language text not null,
  source_language text not null,
  translated_text text not null,

  source_content_hash text not null,

  provider text not null default 'google_nmt',

  created_at timestamptz not null default now(),

  constraint message_translations_language_check
    check (target_language in ('fr', 'en', 'es')),

  constraint message_translations_source_language_check
    check (source_language in ('fr', 'en', 'es')),

  constraint message_translations_provider_check
    check (provider in ('google_nmt', 'google_basic')),

  constraint message_translations_unique_cache
    unique (message_id, target_language, source_content_hash),

  constraint message_translations_non_empty_text
    check (char_length(btrim(translated_text)) >= 1),

  constraint message_translations_non_empty_hash
    check (char_length(btrim(source_content_hash)) >= 1)
);

create index message_translations_message_idx
  on public.message_translations (message_id);


-- =========================================================
-- 2. PRÉFÉRENCES PAR UTILISATEUR ET CONVERSATION
-- =========================================================

create table public.user_conversation_translation_settings (
  user_id uuid not null
    references public.profiles(id) on delete cascade,

  conversation_id uuid not null
    references public.conversations(id) on delete cascade,

  target_language text,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint user_conversation_translation_settings_pkey
    primary key (user_id, conversation_id),

  constraint user_conversation_translation_settings_language_check
    check (
      target_language is null
      or target_language in ('fr', 'en', 'es')
    )
);


-- =========================================================
-- 3. TRIGGER UPDATED_AT
-- =========================================================

create trigger user_conversation_translation_settings_set_updated_at
  before update on public.user_conversation_translation_settings
  for each row
  execute function public.user_settings_set_updated_at();


-- =========================================================
-- 4. RLS : CACHE DES TRADUCTIONS
-- =========================================================

alter table public.message_translations
  enable row level security;

create policy "message_translations_select_member"
  on public.message_translations
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.messages m
      join public.conversation_members cm
        on cm.conversation_id = m.conversation_id
      where m.id = message_translations.message_id
        and m.deleted_at is null
        and cm.user_id = (select auth.uid())
    )
  );

-- Les écritures sont réservées à service_role.


-- =========================================================
-- 5. RLS : PRÉFÉRENCES UTILISATEUR
-- =========================================================

alter table public.user_conversation_translation_settings
  enable row level security;

create policy "translation_settings_select_own_member"
  on public.user_conversation_translation_settings
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.conversation_members cm
      where cm.conversation_id =
        user_conversation_translation_settings.conversation_id
        and cm.user_id = (select auth.uid())
    )
  );

create policy "translation_settings_insert_own_member"
  on public.user_conversation_translation_settings
  for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.conversation_members cm
      where cm.conversation_id =
        user_conversation_translation_settings.conversation_id
        and cm.user_id = (select auth.uid())
    )
  );

create policy "translation_settings_update_own_member"
  on public.user_conversation_translation_settings
  for update
  to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.conversation_members cm
      where cm.conversation_id =
        user_conversation_translation_settings.conversation_id
        and cm.user_id = (select auth.uid())
    )
  )
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.conversation_members cm
      where cm.conversation_id =
        user_conversation_translation_settings.conversation_id
        and cm.user_id = (select auth.uid())
    )
  );

create policy "translation_settings_delete_own_member"
  on public.user_conversation_translation_settings
  for delete
  to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.conversation_members cm
      where cm.conversation_id =
        user_conversation_translation_settings.conversation_id
        and cm.user_id = (select auth.uid())
    )
  );


-- =========================================================
-- 6. PERMISSIONS
-- =========================================================

revoke all on table public.message_translations
  from anon, authenticated;

grant select on table public.message_translations
  to authenticated;

grant all on table public.message_translations
  to service_role;

revoke all on table public.user_conversation_translation_settings
  from anon;

grant select, insert, update, delete
  on table public.user_conversation_translation_settings
  to authenticated;

grant all on table public.user_conversation_translation_settings
  to service_role;

commit;


