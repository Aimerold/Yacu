begin;
select plan(9);

-- Tables et contraintes
select has_table('public', 'message_translations', 'message_translations existe');
select has_table(
  'public',
  'user_conversation_translation_settings',
  'user_conversation_translation_settings existe'
);

select has_column('public', 'message_translations', 'source_content_hash');
select has_column('public', 'user_conversation_translation_settings', 'target_language');

select col_is_pk(
  'public',
  'user_conversation_translation_settings',
  ARRAY['user_id', 'conversation_id'],
  'clé primaire composite sur (user_id, conversation_id)'
);

select index_is_unique(
  'public',
  'message_translations',
  'message_translations_unique_cache',
  'contrainte unique sur (message_id, target_language, source_content_hash)'
);

-- RLS activé
select policies_are(
  'public',
  'message_translations',
  ARRAY['message_translations_select_member'],
  'seule la politique de lecture membre est définie'
);

select policies_are(
  'public',
  'user_conversation_translation_settings',
  ARRAY[
    'user_conversation_translation_settings_select_own',
    'user_conversation_translation_settings_insert_own',
    'user_conversation_translation_settings_update_own',
    'user_conversation_translation_settings_delete_own'
  ],
  'politiques CRUD propres aux préférences utilisateur'
);

-- Contraintes de langue
select throws_like(
  $$ insert into public.message_translations (
       message_id, target_language, source_language,
       translated_text, source_content_hash, provider
     ) values (
       gen_random_uuid(), 'zz', 'fr', 'x', 'hash', 'google_nmt'
     ) $$,
  '%message_translations_language_check%',
  'langue cible invalide rejetée'
);

select * from finish();
rollback;
