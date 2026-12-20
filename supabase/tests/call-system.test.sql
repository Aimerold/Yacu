begin;
select plan(32);

-- =============================================================================
-- Fixtures
-- =============================================================================

insert into auth.users (id, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data, is_super_admin)
values
  ('11111111-1111-1111-1111-111111111111', 'caller@yacu.test', 'disabled', now(), now(), now(), '{}', '{}', false),
  ('22222222-2222-2222-2222-222222222222', 'callee@yacu.test', 'disabled', now(), now(), now(), '{}', '{}', false),
  ('33333333-3333-3333-3333-333333333333', 'busy@yacu.test',   'disabled', now(), now(), now(), '{}', '{}', false),
  ('44444444-4444-4444-4444-444444444444', 'extra1@yacu.test', 'disabled', now(), now(), now(), '{}', '{}', false),
  ('55555555-5555-5555-5555-555555555555', 'extra2@yacu.test', 'disabled', now(), now(), now(), '{}', '{}', false),
  ('66666666-6666-6666-6666-666666666666', 'extra3@yacu.test', 'disabled', now(), now(), now(), '{}', '{}', false)
on conflict (id) do nothing;

insert into public.profiles (id, username, display_name, created_at, updated_at)
values
  ('11111111-1111-1111-1111-111111111111', 'caller', 'Caller', now(), now()),
  ('22222222-2222-2222-2222-222222222222', 'callee', 'Callee', now(), now()),
  ('33333333-3333-3333-3333-333333333333', 'busy',   'Busy',   now(), now()),
  ('44444444-4444-4444-4444-444444444444', 'extra1', 'Extra 1', now(), now()),
  ('55555555-5555-5555-5555-555555555555', 'extra2', 'Extra 2', now(), now()),
  ('66666666-6666-6666-6666-666666666666', 'extra3', 'Extra 3', now(), now())
on conflict (id) do nothing;

insert into public.conversations (id, user_a_id, user_b_id, created_by, type, is_active)
values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111', 'direct', true),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', '11111111-1111-1111-1111-111111111111', 'direct', true),
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', '11111111-1111-1111-1111-111111111111', '44444444-4444-4444-4444-444444444444', '11111111-1111-1111-1111-111111111111', 'direct', true),
  ('dddddddd-dddd-dddd-dddd-dddddddddddd', '11111111-1111-1111-1111-111111111111', '55555555-5555-5555-5555-555555555555', '11111111-1111-1111-1111-111111111111', 'direct', true),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', '11111111-1111-1111-1111-111111111111', '66666666-6666-6666-6666-666666666666', '11111111-1111-1111-1111-111111111111', 'direct', true),
  ('ffffffff-ffff-ffff-ffff-ffffffffffff', '22222222-2222-2222-2222-222222222222', '33333333-3333-3333-3333-333333333333', '22222222-2222-2222-2222-222222222222', 'direct', true)
on conflict (id) do nothing;

-- =============================================================================
-- A. Permissions
-- =============================================================================

select function_privs_are(
  'public', 'start_call', array['uuid', 'uuid', 'text'],
  'authenticated', array['EXECUTE'],
  'start_call(uuid, uuid, text) : EXECUTE pour authenticated'
);

select function_privs_are(
  'public', 'start_call', array['uuid', 'uuid', 'text'],
  'service_role', array['EXECUTE'],
  'start_call(uuid, uuid, text) : EXECUTE pour service_role'
);

select function_privs_are(
  'public', 'start_call', array['uuid', 'uuid'],
  'authenticated', array['EXECUTE'],
  'start_call(uuid, uuid) : EXECUTE pour authenticated'
);

select function_privs_are(
  'public', 'start_call', array['uuid', 'uuid'],
  'service_role', array['EXECUTE'],
  'start_call(uuid, uuid) : EXECUTE pour service_role'
);

select function_privs_are(
  'public', 'create_call_log_message', array['uuid'],
  'service_role', array['EXECUTE'],
  'create_call_log_message(uuid) : EXECUTE uniquement pour service_role'
);

select function_privs_are(
  'public', 'create_call_log_message', array['uuid'],
  'authenticated', array[]::text[],
  'create_call_log_message(uuid) : PAS de EXECUTE pour authenticated'
);

select function_privs_are(
  'public', 'create_call_log_message', array['uuid'],
  'anon', array[]::text[],
  'create_call_log_message(uuid) : PAS de EXECUTE pour anon'
);

-- =============================================================================
-- Table temporaire pour capturer les IDs d'appel créés par start_call.
-- =============================================================================

create temporary table if not exists test_call_ids (
  label text primary key,
  call_id uuid
);

truncate test_call_ids;

-- =============================================================================
-- B. Appels privés audio et vidéo (signature à 3 arguments)
-- =============================================================================

do $$ begin
  perform set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
end $$;

-- 1. Appel audio privé
select lives_ok(
  $$ insert into test_call_ids (label, call_id)
     select 'audio3arg', id from public.start_call('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'::uuid, '22222222-2222-2222-2222-222222222222'::uuid, 'audio') $$,
  'Démarrer un appel audio privé avec la signature à 3 arguments'
);

select results_eq(
  $$ select status, type, mode from public.calls where id = (select call_id from test_call_ids where label = 'audio3arg') $$,
  $$ values ('ringing'::text, 'private'::text, 'audio'::text) $$,
  'L''appel audio privé est en ringing, type private, mode audio'
);

update public.calls set status = 'ended', end_reason = 'hangup', ended_at = now(), started_at = now()
where id = (select call_id from test_call_ids where label = 'audio3arg');

-- 2. Appel vidéo privé
select lives_ok(
  $$ insert into test_call_ids (label, call_id)
     select 'video3arg', id from public.start_call('cccccccc-cccc-cccc-cccc-cccccccccccc'::uuid, '44444444-4444-4444-4444-444444444444'::uuid, 'video') $$,
  'Démarrer un appel vidéo privé avec la signature à 3 arguments'
);

select results_eq(
  $$ select status, type, mode from public.calls where id = (select call_id from test_call_ids where label = 'video3arg') $$,
  $$ values ('ringing'::text, 'private'::text, 'video'::text) $$,
  'L''appel vidéo privé est en ringing, type private, mode video'
);

update public.calls set status = 'ended', end_reason = 'hangup', ended_at = now(), started_at = now()
where id = (select call_id from test_call_ids where label = 'video3arg');

-- =============================================================================
-- C. Signature historique à 2 arguments
-- =============================================================================

select lives_ok(
  $$ insert into test_call_ids (label, call_id)
     select 'audio2arg', id from public.start_call('dddddddd-dddd-dddd-dddd-dddddddddddd'::uuid, '55555555-5555-5555-5555-555555555555'::uuid) $$,
  'Démarrer un appel avec l''ancienne signature à 2 arguments'
);

select results_eq(
  $$ select status, type, mode from public.calls where id = (select call_id from test_call_ids where label = 'audio2arg') $$,
  $$ values ('ringing'::text, 'private'::text, 'audio'::text) $$,
  'L''ancienne signature démarre bien un appel audio'
);

update public.calls set status = 'ended', end_reason = 'hangup', ended_at = now(), started_at = now()
where id = (select call_id from test_call_ids where label = 'audio2arg');

-- =============================================================================
-- D. Rejets de mode
-- =============================================================================

select throws_ok(
  $$ select public.start_call('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee'::uuid, '66666666-6666-6666-6666-666666666666'::uuid, 'screen') $$,
  'invalid_call_mode',
  'Rejeter un mode invalide'
);

select throws_ok(
  $$ select public.start_call('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee'::uuid, '66666666-6666-6666-6666-666666666666'::uuid, null) $$,
  'invalid_call_mode',
  'Rejeter un mode NULL'
);

-- =============================================================================
-- E. Sécurité d'authentification
-- =============================================================================

do $$ begin
  perform set_config('request.jwt.claim.sub', '', true);
end $$;

select throws_ok(
  $$ select public.start_call('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee'::uuid, '66666666-6666-6666-6666-666666666666'::uuid, 'audio') $$,
  'not_authenticated',
  'Empêcher un utilisateur non authentifié de démarrer un appel'
);

do $$ begin
  perform set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
end $$;

select throws_ok(
  $$ select public.start_call('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee'::uuid, '11111111-1111-1111-1111-111111111111'::uuid, 'audio') $$,
  'cannot_call_yourself',
  'Empêcher un utilisateur de s''appeler lui-même'
);

-- =============================================================================
-- F. Appelant déjà occupé
-- =============================================================================

insert into public.calls (id, conversation_id, caller_id, callee_id, status, type, mode)
values ('00000000-0000-0000-0000-000000000001', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'ringing', 'private', 'audio');

select throws_ok(
  $$ select public.start_call('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee'::uuid, '66666666-6666-6666-6666-666666666666'::uuid, 'audio') $$,
  'user_already_in_call',
  'Refuser un appel si l''appelant est déjà occupé'
);

update public.calls set status = 'ended', end_reason = 'hangup', ended_at = now() where id = '00000000-0000-0000-0000-000000000001';

-- =============================================================================
-- G. Destinataire occupé
-- =============================================================================

insert into public.calls (id, conversation_id, caller_id, callee_id, status, type, mode)
values ('00000000-0000-0000-0000-000000000002', 'ffffffff-ffff-ffff-ffff-ffffffffffff', '22222222-2222-2222-2222-222222222222', '66666666-6666-6666-6666-666666666666', 'ringing', 'private', 'audio');

select lives_ok(
  $$ insert into test_call_ids (label, call_id)
     select 'videoBusy', id from public.start_call('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee'::uuid, '66666666-6666-6666-6666-666666666666'::uuid, 'video') $$,
  'Accepter un nouvel appel alors que le destinataire est occupé'
);

select results_eq(
  $$ select status, end_reason, type, mode from public.calls where id = (select call_id from test_call_ids where label = 'videoBusy') $$,
  $$ values ('busy'::text, 'busy'::text, 'private'::text, 'video'::text) $$,
  'Un destinataire occupé produit un appel busy avec le mode demandé'
);

update public.calls set status = 'ended', end_reason = 'hangup', ended_at = now() where id = '00000000-0000-0000-0000-000000000002';

-- =============================================================================
-- H. Journal d'appel
-- =============================================================================

update public.calls set status = 'ended', end_reason = 'hangup', ended_at = now(), started_at = now()
where id = (select call_id from test_call_ids where label = 'videoBusy');

select results_eq(
  $$ select count(*)::integer from public.messages where call_id = (select call_id from test_call_ids where label = 'videoBusy') and type = 'call_log' $$,
  $$ values (1) $$,
  'Un call_log est créé pour l''appel terminé'
);

select results_eq(
  $$ select content::jsonb->>'mode' as mode from public.messages where call_id = (select call_id from test_call_ids where label = 'videoBusy') and type = 'call_log' $$,
  $$ values ('video'::text) $$,
  'Le journal conserve le mode video de l''appel'
);

select lives_ok(
  $$ select public.create_call_log_message((select call_id from test_call_ids where label = 'videoBusy')) $$,
  'create_call_log_message est idempotente'
);

select results_eq(
  $$ select count(*)::integer from public.messages where call_id = (select call_id from test_call_ids where label = 'videoBusy') and type = 'call_log' $$,
  $$ values (1) $$,
  'Aucun doublon de call_log n''est créé'
);

select lives_ok(
  $$ insert into test_call_ids (label, call_id)
     select 'audioRinging', id from public.start_call('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'::uuid, '22222222-2222-2222-2222-222222222222'::uuid, 'audio') $$,
  'Démarrer un appel audio pour tester l''absence de log ringing'
);

select results_eq(
  $$ select count(*)::integer from public.messages where call_id = (select call_id from test_call_ids where label = 'audioRinging') and type = 'call_log' $$,
  $$ values (0) $$,
  'Aucun call_log n''est créé pour un appel ringing'
);

update public.calls set status = 'ended', end_reason = 'hangup', ended_at = now()
where id = (select call_id from test_call_ids where label = 'audioRinging');

insert into public.calls (id, conversation_id, caller_id, callee_id, status, type, mode)
values ('00000000-0000-0000-0000-000000000003', 'ffffffff-ffff-ffff-ffff-ffffffffffff', '22222222-2222-2222-2222-222222222222', '55555555-5555-5555-5555-555555555555', 'ringing', 'private', 'audio');

select lives_ok(
  $$ insert into test_call_ids (label, call_id)
     select 'audioBusy', id from public.start_call('dddddddd-dddd-dddd-dddd-dddddddddddd'::uuid, '55555555-5555-5555-5555-555555555555'::uuid, 'audio') $$,
  'Démarrer un appel audio dont le destinataire est occupé'
);

select results_eq(
  $$ select count(*)::integer from public.messages where call_id = (select call_id from test_call_ids where label = 'audioBusy') and type = 'call_log' $$,
  $$ values (1) $$,
  'Un call_log est créé pour l''appel audio busy'
);

select results_eq(
  $$ select content::jsonb->>'mode' as mode from public.messages where call_id = (select call_id from test_call_ids where label = 'audioBusy') and type = 'call_log' $$,
  $$ values ('audio'::text) $$,
  'Le journal conserve le mode audio de l''appel'
);

-- =============================================================================
-- I. Vérification finale des ACL via pg_proc.proacl
-- =============================================================================

select ok(
  coalesce(
    (select array_to_string(proacl, ',')
     from pg_proc
     where proname = 'start_call'
       and pg_get_function_identity_arguments(oid) = 'p_conversation_id uuid, p_callee_id uuid, p_mode text'),
    ''
  ) like '%authenticated=%X%' and
  coalesce(
    (select array_to_string(proacl, ',')
     from pg_proc
     where proname = 'start_call'
       and pg_get_function_identity_arguments(oid) = 'p_conversation_id uuid, p_callee_id uuid, p_mode text'),
    ''
  ) like '%service_role=%X%',
  'ACL de start_call(uuid, uuid, text) : EXECUTE pour authenticated et service_role'
);

select ok(
  coalesce(
    (select array_to_string(proacl, ',')
     from pg_proc
     where proname = 'start_call'
       and pg_get_function_identity_arguments(oid) = 'p_conversation_id uuid, p_callee_id uuid'),
    ''
  ) like '%authenticated=%X%' and
  coalesce(
    (select array_to_string(proacl, ',')
     from pg_proc
     where proname = 'start_call'
       and pg_get_function_identity_arguments(oid) = 'p_conversation_id uuid, p_callee_id uuid'),
    ''
  ) like '%service_role=%X%',
  'ACL de start_call(uuid, uuid) : EXECUTE pour authenticated et service_role'
);

select ok(
  coalesce(
    (select array_to_string(proacl, ',')
     from pg_proc
     where proname = 'create_call_log_message'
       and pg_get_function_identity_arguments(oid) = 'p_call_id uuid'),
    ''
  ) like '%service_role=%X%' and
  not coalesce(
    (select array_to_string(proacl, ',')
     from pg_proc
     where proname = 'create_call_log_message'
       and pg_get_function_identity_arguments(oid) = 'p_call_id uuid'),
    ''
  ) like '%authenticated=%',
  'ACL de create_call_log_message(uuid) : EXECUTE uniquement pour service_role'
);

select * from finish();
rollback;

