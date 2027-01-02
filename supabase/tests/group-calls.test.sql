begin;
select plan(37);

insert into auth.users (
  id,
  email,
  encrypted_password,
  email_confirmed_at,
  created_at,
  updated_at,
  raw_app_meta_data,
  raw_user_meta_data,
  is_super_admin
)
select
  ('71000000-0000-0000-0000-' || lpad(user_no::text, 12, '0'))::uuid,
  format('group-call-%s@yacu.test', user_no),
  'disabled',
  now(),
  now(),
  now(),
  '{}',
  -- Le trigger handle_new_yacu_user génère un username à partir de raw_user_meta_data
  -- ou, à défaut, des 8 premiers caractères de l'ID. Tous les utilisateurs de cette
  -- fixture partageant le même préfixe, il faut fournir un username explicite et
  -- unique pour éviter la violation de profiles_username_lower_unique.
  jsonb_build_object(
    'username', format('group_call_user_%s', user_no),
    'display_name', format('Group Call User %s', user_no)
  ),
  false
from generate_series(1, 16) as users(user_no)
on conflict (id) do nothing;

insert into public.profiles (id, username, display_name, created_at, updated_at)
select
  ('71000000-0000-0000-0000-' || lpad(user_no::text, 12, '0'))::uuid,
  format('group_call_user_%s', user_no),
  format('Group Call User %s', user_no),
  now(),
  now()
from generate_series(1, 16) as users(user_no)
on conflict (id) do nothing;

insert into public.conversations (id, user_a_id, user_b_id, created_by, type, name, is_active)
values
  ('72000000-0000-0000-0000-000000000001', null, null, '71000000-0000-0000-0000-000000000001', 'group', 'Group call test 1', true),
  ('72000000-0000-0000-0000-000000000002', null, null, '71000000-0000-0000-0000-000000000004', 'group', 'Group call test 2', true),
  ('72000000-0000-0000-0000-000000000003', null, null, '71000000-0000-0000-0000-000000000006', 'group', 'Group call test 3', true),
  ('72000000-0000-0000-0000-000000000004', null, null, '71000000-0000-0000-0000-000000000008', 'group', 'Group call test 4', true),
  ('72000000-0000-0000-0000-000000000005', null, null, '71000000-0000-0000-0000-000000000010', 'group', 'Group call test 5', true),
  ('72000000-0000-0000-0000-000000000006', null, null, '71000000-0000-0000-0000-000000000014', 'group', 'Group call test 6', true)
on conflict (id) do nothing;

insert into public.conversation_members (conversation_id, user_id)
values
  ('72000000-0000-0000-0000-000000000001', '71000000-0000-0000-0000-000000000001'),
  ('72000000-0000-0000-0000-000000000001', '71000000-0000-0000-0000-000000000002'),
  ('72000000-0000-0000-0000-000000000001', '71000000-0000-0000-0000-000000000003'),
  ('72000000-0000-0000-0000-000000000002', '71000000-0000-0000-0000-000000000004'),
  ('72000000-0000-0000-0000-000000000002', '71000000-0000-0000-0000-000000000005'),
  ('72000000-0000-0000-0000-000000000003', '71000000-0000-0000-0000-000000000006'),
  ('72000000-0000-0000-0000-000000000003', '71000000-0000-0000-0000-000000000007'),
  ('72000000-0000-0000-0000-000000000004', '71000000-0000-0000-0000-000000000008'),
  ('72000000-0000-0000-0000-000000000004', '71000000-0000-0000-0000-000000000009'),
  ('72000000-0000-0000-0000-000000000005', '71000000-0000-0000-0000-000000000010'),
  ('72000000-0000-0000-0000-000000000005', '71000000-0000-0000-0000-000000000011'),
  ('72000000-0000-0000-0000-000000000005', '71000000-0000-0000-0000-000000000012'),
  ('72000000-0000-0000-0000-000000000005', '71000000-0000-0000-0000-000000000013'),
  ('72000000-0000-0000-0000-000000000006', '71000000-0000-0000-0000-000000000014'),
  ('72000000-0000-0000-0000-000000000006', '71000000-0000-0000-0000-000000000015'),
  ('72000000-0000-0000-0000-000000000006', '71000000-0000-0000-0000-000000000016')
on conflict (conversation_id, user_id) do nothing;

-- Désactivation locale des triggers HTTP pour isoler les tests de la logique SQL.
-- start_group_call insère dans public.calls, ce qui déclenche "send-call-notification"
-- et appelle yacu_call_edge_function(). Les secrets Vault n'étant pas disponibles en
-- local, on neutralise temporairement les triggers HTTP et on les réactive en fin de test.
alter table public.calls disable trigger "send-call-notification";
alter table public.messages disable trigger "push_on_message_insert";

create temporary table if not exists test_group_call_ids (
  label text primary key,
  call_id uuid
);
truncate test_group_call_ids;

-- start_group_call creates a group call and initializes its participants.
select set_config('request.jwt.claim.sub', '71000000-0000-0000-0000-000000000001', true);
select lives_ok(
  $$ insert into test_group_call_ids (label, call_id)
     select 'start', id
     from public.start_group_call(
       '72000000-0000-0000-0000-000000000001',
       'audio',
       array[
         '71000000-0000-0000-0000-000000000002'::uuid,
         '71000000-0000-0000-0000-000000000003'::uuid
       ]
     ) $$,
  'start_group_call creates a group call'
);

select results_eq(
  $$ select type, callee_id, status
     from public.calls
     where id = (select call_id from test_group_call_ids where label = 'start') $$,
  $$ values ('group'::text, null::uuid, 'ringing'::text) $$,
  'Group call has type group, no callee, and ringing status'
);

select is(
  (select status from public.call_participants
   where call_id = (select call_id from test_group_call_ids where label = 'start')
     and user_id = '71000000-0000-0000-0000-000000000001'),
  'accepted'::text,
  'Organizer starts as accepted'
);

select results_eq(
  $$ select user_id, status
     from public.call_participants
     where call_id = (select call_id from test_group_call_ids where label = 'start')
       and role = 'participant'
     order by user_id $$,
  $$ values
       ('71000000-0000-0000-0000-000000000002'::uuid, 'invited'::text),
       ('71000000-0000-0000-0000-000000000003'::uuid, 'invited'::text) $$,
  'Invitees start as invited'
);

-- accept_call_invitation accepts the invite and advances the global call.
select set_config('request.jwt.claim.sub', '71000000-0000-0000-0000-000000000004', true);
select lives_ok(
  $$ insert into test_group_call_ids (label, call_id)
     select 'accept', id
     from public.start_group_call(
       '72000000-0000-0000-0000-000000000002',
       'audio',
       array['71000000-0000-0000-0000-000000000005'::uuid]
     ) $$,
  'Create call for acceptance test'
);
select set_config('request.jwt.claim.sub', '71000000-0000-0000-0000-000000000005', true);
select lives_ok(
  $$ select public.accept_call_invitation(
       (select call_id from test_group_call_ids where label = 'accept')
     ) $$,
  'accept_call_invitation accepts an invitation'
);
select is(
  (select status from public.call_participants
   where call_id = (select call_id from test_group_call_ids where label = 'accept')
     and user_id = '71000000-0000-0000-0000-000000000005'),
  'accepted'::text,
  'Accepted participant status is accepted'
);
select is(
  (select status from public.calls
   where id = (select call_id from test_group_call_ids where label = 'accept')),
  'accepted'::text,
  'Accepting an invitation advances a ringing call to accepted'
);

-- decline_call_invitation marks a call lonely when no invitees remain.
select set_config('request.jwt.claim.sub', '71000000-0000-0000-0000-000000000006', true);
select lives_ok(
  $$ insert into test_group_call_ids (label, call_id)
     select 'decline', id
     from public.start_group_call(
       '72000000-0000-0000-0000-000000000003',
       'audio',
       array['71000000-0000-0000-0000-000000000007'::uuid]
     ) $$,
  'Create call for decline test'
);
select set_config('request.jwt.claim.sub', '71000000-0000-0000-0000-000000000007', true);
select lives_ok(
  $$ select public.decline_call_invitation(
       (select call_id from test_group_call_ids where label = 'decline')
     ) $$,
  'decline_call_invitation declines an invitation'
);
select is(
  (select status from public.call_participants
   where call_id = (select call_id from test_group_call_ids where label = 'decline')
     and user_id = '71000000-0000-0000-0000-000000000007'),
  'declined'::text,
  'Declined participant status is declined'
);
select ok(
  (select lonely_since_at is not null from public.calls
   where id = (select call_id from test_group_call_ids where label = 'decline')),
  'Declining the last invite sets lonely_since_at'
);

-- join_call transitions an accepted participant to joining and the call to ongoing.
select set_config('request.jwt.claim.sub', '71000000-0000-0000-0000-000000000008', true);
select lives_ok(
  $$ insert into test_group_call_ids (label, call_id)
     select 'join', id
     from public.start_group_call(
       '72000000-0000-0000-0000-000000000004',
       'video',
       array['71000000-0000-0000-0000-000000000009'::uuid]
     ) $$,
  'Create call for join test'
);
select set_config('request.jwt.claim.sub', '71000000-0000-0000-0000-000000000009', true);
select lives_ok(
  $$ select public.accept_call_invitation(
       (select call_id from test_group_call_ids where label = 'join')
     ) $$,
  'Accept invitation before joining'
);
select lives_ok(
  $$ select public.join_call(
       (select call_id from test_group_call_ids where label = 'join')
     ) $$,
  'join_call starts joining'
);
select is(
  (select status from public.call_participants
   where call_id = (select call_id from test_group_call_ids where label = 'join')
     and user_id = '71000000-0000-0000-0000-000000000009'),
  'joining'::text,
  'Joining participant status is joining'
);
select is(
  (select status from public.calls
   where id = (select call_id from test_group_call_ids where label = 'join')),
  'ongoing'::text,
  'Joining a group call advances it to ongoing'
);

-- leave_call accepts all active participant states.
select set_config('request.jwt.claim.sub', '71000000-0000-0000-0000-000000000010', true);
select lives_ok(
  $$ insert into test_group_call_ids (label, call_id)
     select 'leave', id
     from public.start_group_call(
       '72000000-0000-0000-0000-000000000005',
       'audio',
       array[
         '71000000-0000-0000-0000-000000000011'::uuid,
         '71000000-0000-0000-0000-000000000012'::uuid,
         '71000000-0000-0000-0000-000000000013'::uuid
       ]
     ) $$,
  'Create call for leave tests'
);

select set_config('request.jwt.claim.sub', '71000000-0000-0000-0000-000000000011', true);
select lives_ok(
  $$ select public.accept_call_invitation(
       (select call_id from test_group_call_ids where label = 'leave')
     ) $$,
  'Accept before leaving from accepted'
);
select lives_ok(
  $$ select public.leave_call(
       (select call_id from test_group_call_ids where label = 'leave')
     ) $$,
  'leave_call handles accepted'
);
select is(
  (select status from public.call_participants
   where call_id = (select call_id from test_group_call_ids where label = 'leave')
     and user_id = '71000000-0000-0000-0000-000000000011'),
  'left'::text,
  'Accepted participant becomes left'
);

select set_config('request.jwt.claim.sub', '71000000-0000-0000-0000-000000000012', true);
select lives_ok(
  $$ select public.accept_call_invitation(
       (select call_id from test_group_call_ids where label = 'leave')
     ) $$,
  'Accept before joining and leaving'
);
select lives_ok(
  $$ select public.join_call(
       (select call_id from test_group_call_ids where label = 'leave')
     ) $$,
  'Join before leaving from joining'
);
select lives_ok(
  $$ select public.leave_call(
       (select call_id from test_group_call_ids where label = 'leave')
     ) $$,
  'leave_call handles joining'
);
select is(
  (select status from public.call_participants
   where call_id = (select call_id from test_group_call_ids where label = 'leave')
     and user_id = '71000000-0000-0000-0000-000000000012'),
  'left'::text,
  'Joining participant becomes left'
);

select set_config('request.jwt.claim.sub', '71000000-0000-0000-0000-000000000013', true);
select lives_ok(
  $$ select public.accept_call_invitation(
       (select call_id from test_group_call_ids where label = 'leave')
     ) $$,
  'Accept before joining to joined'
);
select lives_ok(
  $$ select public.join_call(
       (select call_id from test_group_call_ids where label = 'leave')
     ) $$,
  'Join before simulating the media webhook'
);
update public.call_participants
set status = 'joined',
    joined_at = now()
where call_id = (select call_id from test_group_call_ids where label = 'leave')
  and user_id = '71000000-0000-0000-0000-000000000013';
select is(
  (select status from public.call_participants
   where call_id = (select call_id from test_group_call_ids where label = 'leave')
     and user_id = '71000000-0000-0000-0000-000000000013'),
  'joined'::text,
  'Media webhook has marked the participant joined'
);
select lives_ok(
  $$ select public.leave_call(
       (select call_id from test_group_call_ids where label = 'leave')
     ) $$,
  'leave_call handles joined'
);
select is(
  (select status from public.call_participants
   where call_id = (select call_id from test_group_call_ids where label = 'leave')
     and user_id = '71000000-0000-0000-0000-000000000013'),
  'left'::text,
  'Joined participant becomes left'
);

-- end_call_group is organizer-only and closes every participant.
select set_config('request.jwt.claim.sub', '71000000-0000-0000-0000-000000000014', true);
select lives_ok(
  $$ insert into test_group_call_ids (label, call_id)
     select 'end', id
     from public.start_group_call(
       '72000000-0000-0000-0000-000000000006',
       'audio',
       array[
         '71000000-0000-0000-0000-000000000015'::uuid,
         '71000000-0000-0000-0000-000000000016'::uuid
       ]
     ) $$,
  'Create call for end test'
);
select set_config('request.jwt.claim.sub', '71000000-0000-0000-0000-000000000015', true);
select lives_ok(
  $$ select public.accept_call_invitation(
       (select call_id from test_group_call_ids where label = 'end')
     ) $$,
  'Accept before end test'
);
select lives_ok(
  $$ select public.join_call(
       (select call_id from test_group_call_ids where label = 'end')
     ) $$,
  'Join before end test'
);
select throws_ok(
  $$ select public.end_call_group(
       (select call_id from test_group_call_ids where label = 'end')
     ) $$,
  'forbidden',
  'A non-organizer cannot end the group call'
);
select set_config('request.jwt.claim.sub', '71000000-0000-0000-0000-000000000014', true);
select lives_ok(
  $$ select public.end_call_group(
       (select call_id from test_group_call_ids where label = 'end')
     ) $$,
  'Organizer ends the group call'
);
select is(
  (select status from public.calls
   where id = (select call_id from test_group_call_ids where label = 'end')),
  'ended'::text,
  'Ended group call has ended status'
);
select results_eq(
  $$ select user_id, status
     from public.call_participants
     where call_id = (select call_id from test_group_call_ids where label = 'end')
     order by user_id $$,
  $$ values
       ('71000000-0000-0000-0000-000000000014'::uuid, 'left'::text),
       ('71000000-0000-0000-0000-000000000015'::uuid, 'left'::text),
       ('71000000-0000-0000-0000-000000000016'::uuid, 'missed'::text) $$,
  'Ending marks active participants left and pending invitees missed'
);

select * from finish();

-- Réactivation des triggers pour ne pas affecter les autres tests/sessions.
alter table public.calls enable trigger "send-call-notification";
alter table public.messages enable trigger "push_on_message_insert";

rollback;
