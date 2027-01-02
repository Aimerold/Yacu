-- =============================================================================
-- SEC-3.2 : tests de privilèges des RPC de gestion des groupes
-- =============================================================================
-- Objectif : vérifier que anon n'a plus EXECUTE sur les fonctions sensibles,
-- que PUBLIC n'a pas de privilège hérité, et que authenticated/service_role
-- conservent leurs permissions.
-- =============================================================================

begin;
select plan(35);

-- =============================================================================
-- 1. Absence de EXECUTE pour anon
-- =============================================================================

select function_privs_are(
  'public', 'promote_to_admin', array['uuid', 'uuid'],
  'anon', array[]::text[],
  'promote_to_admin : pas de EXECUTE pour anon'
);

select function_privs_are(
  'public', 'demote_from_admin', array['uuid', 'uuid'],
  'anon', array[]::text[],
  'demote_from_admin : pas de EXECUTE pour anon'
);

select function_privs_are(
  'public', 'add_group_members', array['uuid', 'uuid[]'],
  'anon', array[]::text[],
  'add_group_members : pas de EXECUTE pour anon'
);

select function_privs_are(
  'public', 'remove_group_member', array['uuid', 'uuid'],
  'anon', array[]::text[],
  'remove_group_member : pas de EXECUTE pour anon'
);

select function_privs_are(
  'public', 'update_group', array['uuid', 'text', 'text'],
  'anon', array[]::text[],
  'update_group : pas de EXECUTE pour anon'
);

select function_privs_are(
  'public', 'is_conversation_admin', array['uuid'],
  'anon', array[]::text[],
  'is_conversation_admin : pas de EXECUTE pour anon'
);

select function_privs_are(
  'public', 'is_group_avatar_admin', array['text'],
  'anon', array[]::text[],
  'is_group_avatar_admin : pas de EXECUTE pour anon'
);

select function_privs_are(
  'public', 'get_group_members', array['uuid'],
  'anon', array[]::text[],
  'get_group_members : pas de EXECUTE pour anon'
);

select function_privs_are(
  'public', 'leave_group', array['uuid'],
  'anon', array[]::text[],
  'leave_group : pas de EXECUTE pour anon'
);

-- =============================================================================
-- 2. Conservation des permissions pour authenticated
-- =============================================================================

select function_privs_are(
  'public', 'promote_to_admin', array['uuid', 'uuid'],
  'authenticated', array['EXECUTE'],
  'promote_to_admin : EXECUTE conservé pour authenticated'
);

select function_privs_are(
  'public', 'demote_from_admin', array['uuid', 'uuid'],
  'authenticated', array['EXECUTE'],
  'demote_from_admin : EXECUTE conservé pour authenticated'
);

select function_privs_are(
  'public', 'add_group_members', array['uuid', 'uuid[]'],
  'authenticated', array['EXECUTE'],
  'add_group_members : EXECUTE conservé pour authenticated'
);

select function_privs_are(
  'public', 'remove_group_member', array['uuid', 'uuid'],
  'authenticated', array['EXECUTE'],
  'remove_group_member : EXECUTE conservé pour authenticated'
);

select function_privs_are(
  'public', 'update_group', array['uuid', 'text', 'text'],
  'authenticated', array['EXECUTE'],
  'update_group : EXECUTE conservé pour authenticated'
);

select function_privs_are(
  'public', 'is_conversation_admin', array['uuid'],
  'authenticated', array['EXECUTE'],
  'is_conversation_admin : EXECUTE conservé pour authenticated'
);

select function_privs_are(
  'public', 'is_group_avatar_admin', array['text'],
  'authenticated', array['EXECUTE'],
  'is_group_avatar_admin : EXECUTE conservé pour authenticated'
);

select function_privs_are(
  'public', 'get_group_members', array['uuid'],
  'authenticated', array['EXECUTE'],
  'get_group_members : EXECUTE conservé pour authenticated'
);

select function_privs_are(
  'public', 'leave_group', array['uuid'],
  'authenticated', array['EXECUTE'],
  'leave_group : EXECUTE conservé pour authenticated'
);

-- =============================================================================
-- 3. Conservation des permissions pour service_role
-- =============================================================================

select function_privs_are(
  'public', 'promote_to_admin', array['uuid', 'uuid'],
  'service_role', array['EXECUTE'],
  'promote_to_admin : EXECUTE conservé pour service_role'
);

select function_privs_are(
  'public', 'demote_from_admin', array['uuid', 'uuid'],
  'service_role', array['EXECUTE'],
  'demote_from_admin : EXECUTE conservé pour service_role'
);

select function_privs_are(
  'public', 'add_group_members', array['uuid', 'uuid[]'],
  'service_role', array['EXECUTE'],
  'add_group_members : EXECUTE conservé pour service_role'
);

select function_privs_are(
  'public', 'remove_group_member', array['uuid', 'uuid'],
  'service_role', array['EXECUTE'],
  'remove_group_member : EXECUTE conservé pour service_role'
);

select function_privs_are(
  'public', 'update_group', array['uuid', 'text', 'text'],
  'service_role', array['EXECUTE'],
  'update_group : EXECUTE conservé pour service_role'
);

select function_privs_are(
  'public', 'is_conversation_admin', array['uuid'],
  'service_role', array['EXECUTE'],
  'is_conversation_admin : EXECUTE conservé pour service_role'
);

select function_privs_are(
  'public', 'is_group_avatar_admin', array['text'],
  'service_role', array['EXECUTE'],
  'is_group_avatar_admin : EXECUTE conservé pour service_role'
);

select function_privs_are(
  'public', 'get_group_members', array['uuid'],
  'service_role', array['EXECUTE'],
  'get_group_members : EXECUTE conservé pour service_role'
);

select function_privs_are(
  'public', 'leave_group', array['uuid'],
  'service_role', array['EXECUTE'],
  'leave_group : EXECUTE conservé pour service_role'
);

-- =============================================================================
-- 4. Vérification directe de la définition des ACL dans pg_proc
-- =============================================================================

select ok(
  not coalesce(
    (select array_to_string(proacl, ',')
     from pg_proc
     where proname = 'promote_to_admin'
       and pg_get_function_identity_arguments(oid) = 'p_conversation_id uuid, p_user_id uuid'),
    ''
  ) like '%anon=%',
  'ACL pg_proc : promote_to_admin ne contient pas de privilège anon'
);

select ok(
  not coalesce(
    (select array_to_string(proacl, ',')
     from pg_proc
     where proname = 'demote_from_admin'
       and pg_get_function_identity_arguments(oid) = 'p_conversation_id uuid, p_user_id uuid'),
    ''
  ) like '%anon=%',
  'ACL pg_proc : demote_from_admin ne contient pas de privilège anon'
);

select ok(
  not coalesce(
    (select array_to_string(proacl, ',')
     from pg_proc
     where proname = 'add_group_members'
       and pg_get_function_identity_arguments(oid) = 'p_conversation_id uuid, p_user_ids uuid[]'),
    ''
  ) like '%anon=%',
  'ACL pg_proc : add_group_members ne contient pas de privilège anon'
);

select ok(
  coalesce(
    (select array_to_string(proacl, ',')
     from pg_proc
     where proname = 'get_group_members'
       and pg_get_function_identity_arguments(oid) = 'p_conversation_id uuid'),
    ''
  ) like '%authenticated=%X%',
  'ACL pg_proc : get_group_members a bien EXECUTE pour authenticated'
);

-- =============================================================================
-- 5. Non-régression : les fonctions restent appelables par authenticated
-- =============================================================================

-- Fixtures minimales pour tester l'appel effectif.
insert into auth.users (
  id, email, encrypted_password, email_confirmed_at, created_at, updated_at,
  raw_app_meta_data, raw_user_meta_data, is_super_admin
)
values
  ('80000000-0000-0000-0000-000000000001', 'group-admin@yacu.test', 'disabled', now(), now(), now(), '{}',
   -- Fournir un username unique pour éviter la collision générée par handle_new_yacu_user
   -- (qui utiliserait par défaut le préfixe d'ID commun user_80000000).
   jsonb_build_object('username', 'group_admin', 'display_name', 'Group Admin'), false),
  ('80000000-0000-0000-0000-000000000002', 'group-member@yacu.test', 'disabled', now(), now(), now(), '{}',
   jsonb_build_object('username', 'group_member', 'display_name', 'Group Member'), false)
on conflict (id) do nothing;

insert into public.profiles (id, username, display_name, created_at, updated_at)
values
  ('80000000-0000-0000-0000-000000000001', 'group_admin', 'Group Admin', now(), now()),
  ('80000000-0000-0000-0000-000000000002', 'group_member', 'Group Member', now(), now())
on conflict (id) do nothing;

insert into public.conversations (id, user_a_id, user_b_id, created_by, type, name, is_active)
values
  ('81000000-0000-0000-0000-000000000001', null, null, '80000000-0000-0000-0000-000000000001', 'group', 'RPC Privilege Test Group', true)
on conflict (id) do nothing;

insert into public.conversation_members (conversation_id, user_id, role)
values
  ('81000000-0000-0000-0000-000000000001', '80000000-0000-0000-0000-000000000001', 'admin'),
  ('81000000-0000-0000-0000-000000000001', '80000000-0000-0000-0000-000000000002', 'member')
on conflict (conversation_id, user_id) do nothing;

-- Simuler un appel authentifié.
select set_config('request.jwt.claim.sub', '80000000-0000-0000-0000-000000000001', true);

select lives_ok(
  $$ select public.get_group_members('81000000-0000-0000-0000-000000000001'::uuid) $$,
  'get_group_members reste appelable par authenticated'
);

select lives_ok(
  $$ select public.update_group('81000000-0000-0000-0000-000000000001'::uuid, 'Renamed Group', null) $$,
  'update_group reste appelable par authenticated'
);

select lives_ok(
  $$ select public.leave_group('81000000-0000-0000-0000-000000000001'::uuid) $$,
  'leave_group reste appelable par authenticated'
);

select results_eq(
  $$ select name from public.conversations where id = '81000000-0000-0000-0000-000000000001' $$,
  $$ values ('Renamed Group'::text) $$,
  'Le nom du groupe a bien été mis à jour par authenticated'
);

select * from finish();
rollback;
