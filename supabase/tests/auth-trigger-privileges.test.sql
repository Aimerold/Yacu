-- =============================================================================
-- SEC-4.1 : privilèges d'exécution des fonctions de déclencheur auth
-- =============================================================================
-- Objectif : vérifier que le rôle supabase_auth_admin possède EXECUTE sur
-- public.handle_new_yacu_user(), car les triggers on_auth_user_created et
-- on_yacu_user_created s'exécutent sous ce rôle.
-- =============================================================================

begin;
select plan(2);

-- 1. La fonction doit exister.
select has_function(
  'public',
  'handle_new_yacu_user',
  array[]::text[],
  'handle_new_yacu_user() existe'
);

-- 2. supabase_auth_admin doit pouvoir l'exécuter.
select function_privs_are(
  'public',
  'handle_new_yacu_user',
  array[]::text[],
  'supabase_auth_admin',
  array['EXECUTE'],
  'handle_new_yacu_user : EXECUTE pour supabase_auth_admin'
);

select * from finish();
rollback;
