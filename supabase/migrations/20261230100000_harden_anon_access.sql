

-- 1. Table des transitions : RLS, lecture seule pour les connectés
alter table public.call_participant_status_transitions enable row level security;
revoke all on table public.call_participant_status_transitions from public, anon, authenticated;
grant select on table public.call_participant_status_transitions to authenticated;

drop policy if exists "transitions_read_authenticated" on public.call_participant_status_transitions;
create policy "transitions_read_authenticated"
  on public.call_participant_status_transitions
  for select to authenticated using (true);

-- 2. Plus aucun droit automatique pour anon, aujourd'hui et demain
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon;

-- 3. Fonctions appelées par l'application ou par des politiques : connectés seulement
revoke all on function public.create_group(text, uuid[]) from public, anon;
revoke all on function public.end_call(uuid, text, text) from public, anon;
revoke all on function public.mark_call_missed(uuid, text) from public, anon;
revoke all on function public.is_chat_audio_member(text) from public, anon;
revoke all on function public.is_chat_file_member(text) from public, anon;
revoke all on function public.is_valid_avatar_url(text, uuid) from public, anon;

grant execute on function public.create_group(text, uuid[]) to authenticated, service_role;
grant execute on function public.end_call(uuid, text, text) to authenticated, service_role;
grant execute on function public.mark_call_missed(uuid, text) to authenticated, service_role;
grant execute on function public.is_chat_audio_member(text) to authenticated, service_role;
grant execute on function public.is_chat_file_member(text) to authenticated, service_role;
grant execute on function public.is_valid_avatar_url(text, uuid) to authenticated, service_role;

-- 4. Fonctions de déclencheur : personne n'a besoin de les exécuter
revoke all on function public.check_private_call_allowed() from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.handle_new_yacu_user() from public, anon, authenticated;
revoke all on function public.user_settings_set_updated_at() from public, anon, authenticated;
revoke all on function public.yacu_call_edge_function() from public, anon, authenticated;

-- 5. Fonctions mortes (leur table n'existe plus)
drop function if exists public.register_device_token(text, text);
drop function if exists public.device_tokens_set_updated_at();

-- 6. search_path fixe sur les 4 fonctions qui n'en avaient pas (tous leurs noms sont qualifiés)
alter function public.handle_new_user() set search_path = '';
alter function public.handle_new_yacu_user() set search_path = '';
alter function public.get_conversation_overview() set search_path = '';
alter function public.mark_all_delivered() set search_path = '';

-- 7. Politique de lecture en double sur profiles
drop policy if exists "Profiles are viewable by authenticated users" on public.profiles;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'profiles' and cmd = 'SELECT'
  ) then
    raise exception 'profiles would have no SELECT policy left';
  end if;
end $$;

