

-- La production possède déjà ces deux déclencheurs (créés hors migrations).
-- On les versionne à l'identique pour qu'une base reconstruite crée les profils.
create or replace trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_yacu_user();

create or replace trigger on_yacu_user_created
  after insert on auth.users
  for each row execute function public.handle_new_yacu_user();

-- Les triggers sont exécutés sous le rôle supabase_auth_admin. On s'assure
-- donc que ce rôle possède EXECUTE sur la fonction appelée, si le rôle existe.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    grant execute on function public.handle_new_yacu_user() to supabase_auth_admin;
  end if;
end $$;
