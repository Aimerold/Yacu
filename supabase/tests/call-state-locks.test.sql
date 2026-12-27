-- =============================================================================
-- SEC-3.1 : tests de régression des verrous FOR UPDATE dans end_call et
-- update_call_status.
--
-- Ces tests vérifient :
--   1. que les définitions des fonctions contiennent explicitement FOR UPDATE ;
--   2. que les transitions de statut invalides depuis 'accepted' sont rejetées ;
--   3. qu'une seconde acceptation séquentielle est rejetée.
--
-- Note : un test de concurrence réel (deux transactions parallèles) ne peut
-- pas être reproduit de manière fiable dans un seul fichier pgTAP. Le test
-- source vérifie que le verrou est présent ; un test manuel ou un outil
-- dédié (p.ex. pgbench) serait nécessaire pour valider la concurrence.
-- =============================================================================

begin;
select plan(11);

-- =============================================================================
-- Fixtures
-- =============================================================================

insert into auth.users (
  id, email, encrypted_password, email_confirmed_at, created_at, updated_at,
  raw_app_meta_data, raw_user_meta_data, is_super_admin
)
values
  ('11111111-1111-1111-1111-111111111111', 'caller@yacu.test', 'disabled', now(), now(), now(), '{}', '{}', false),
  ('22222222-2222-2222-2222-222222222222', 'callee@yacu.test', 'disabled', now(), now(), now(), '{}', '{}', false)
on conflict (id) do nothing;

insert into public.profiles (id, username, display_name, created_at, updated_at)
values
  ('11111111-1111-1111-1111-111111111111', 'caller', 'Caller', now(), now()),
  ('22222222-2222-2222-2222-222222222222', 'callee', 'Callee', now(), now())
on conflict (id) do nothing;

insert into public.conversations (id, user_a_id, user_b_id, created_by, type, is_active)
values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111', 'direct', true)
on conflict (id) do nothing;

insert into public.conversation_members (conversation_id, user_id)
values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222222')
on conflict (conversation_id, user_id) do nothing;

-- Désactivation locale des triggers HTTP pour isoler les tests du state machine.
alter table public.calls disable trigger "send-call-notification";
alter table public.messages disable trigger "push_on_message_insert";

-- =============================================================================
-- 1. Présence explicite de FOR UPDATE dans les définitions
-- =============================================================================

select ok(
  exists (
    select 1 from pg_proc
    where proname = 'end_call'
      and lower(prosrc) like '%for update%'
  ),
  'end_call contient explicitement FOR UPDATE'
);

select ok(
  exists (
    select 1 from pg_proc
    where proname = 'update_call_status'
      and lower(prosrc) like '%for update%'
  ),
  'update_call_status contient explicitement FOR UPDATE'
);

-- =============================================================================
-- 2. Transitions invalides depuis 'accepted'
-- =============================================================================

do $$ begin
  perform set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
end $$;

insert into public.calls (id, conversation_id, caller_id, callee_id, status, type, mode, started_at)
values ('00000000-0000-0000-0000-000000000010', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        '11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222',
        'accepted', 'private', 'audio', now());

select throws_ok(
  $$ select public.end_call('00000000-0000-0000-0000-000000000010'::uuid, 'missed') $$,
  'call_already_accepted',
  'Un appel accepté ne peut pas redevenir missed'
);

select throws_ok(
  $$ select public.end_call('00000000-0000-0000-0000-000000000010'::uuid, 'declined') $$,
  'call_already_accepted',
  'Un appel accepté ne peut pas redevenir declined'
);

select throws_ok(
  $$ select public.end_call('00000000-0000-0000-0000-000000000010'::uuid, 'busy') $$,
  'call_already_accepted',
  'Un appel accepté ne peut pas redevenir busy'
);

select throws_ok(
  $$ select public.end_call('00000000-0000-0000-0000-000000000010'::uuid, 'cancelled') $$,
  'call_already_accepted',
  'Un appel accepté ne peut pas redevenir cancelled'
);

select lives_ok(
  $$ select public.end_call('00000000-0000-0000-0000-000000000010'::uuid, 'ended') $$,
  'Un appel accepté peut être terminé avec ended'
);

select results_eq(
  $$ select status, end_reason from public.calls where id = '00000000-0000-0000-0000-000000000010' $$,
  $$ values ('ended'::text, 'hangup'::text) $$,
  'L appel terminé a le statut ended et la raison hangup'
);

-- =============================================================================
-- 3. Double acceptation séquentielle rejetée
-- =============================================================================

insert into public.calls (id, conversation_id, caller_id, callee_id, status, type, mode)
values ('00000000-0000-0000-0000-000000000011', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        '11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222',
        'ringing', 'private', 'audio');

select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);

select lives_ok(
  $$ select public.update_call_status('00000000-0000-0000-0000-000000000011'::uuid, 'accepted') $$,
  'Première acceptation d un appel ringing'
);

select results_eq(
  $$ select status, started_at is not null as has_started_at
     from public.calls where id = '00000000-0000-0000-0000-000000000011' $$,
  $$ values ('accepted'::text, true) $$,
  'L appel est accepté et started_at est renseigné'
);

select throws_ok(
  $$ select public.update_call_status('00000000-0000-0000-0000-000000000011'::uuid, 'accepted') $$,
  'call_already_accepted',
  'Seconde acceptation séquentielle rejetée avec call_already_accepted'
);

select * from finish();

-- Réactivation des triggers pour ne pas affecter les autres tests/sessions.
alter table public.calls enable trigger "send-call-notification";
alter table public.messages enable trigger "push_on_message_insert";

rollback;
