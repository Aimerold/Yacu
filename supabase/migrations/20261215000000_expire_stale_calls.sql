-- =============================================================================
-- Nettoyage serveur des appels restés en 'ringing' (appels zombies).
-- =============================================================================
-- Si l'appelant tue son application pendant la sonnerie, le timeout client
-- de 45 secondes n'est jamais atteint. Cette fonction marque automatiquement
-- comme 'missed' / raison 'timeout' les appels toujours en 'ringing' depuis
-- plus de 60 secondes.
-- =============================================================================

create or replace function public.expire_stale_calls()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_updated integer;
begin
  update public.calls
  set
    status = 'missed',
    end_reason = coalesce(end_reason, 'timeout'),
    ended_at = coalesce(ended_at, now())
  where
    status = 'ringing'
    and created_at < now() - interval '60 seconds';

  get diagnostics v_updated = row_count;

  return v_updated;
end;
$$;

-- Droit d'exécution uniquement pour les rôles authentifiés et service_role.
-- anon n'a pas accès.
revoke all on function public.expire_stale_calls() from public;
grant execute on function public.expire_stale_calls() to authenticated;
grant execute on function public.expire_stale_calls() to service_role;

-- =============================================================================
-- Planification automatique toutes les minutes avec pg_cron, si disponible.
-- Si pg_cron n'est pas activé sur l'instance, exécutez manuellement dans le
-- dashboard Supabase :
--   select cron.schedule('expire-stale-calls', '* * * * *',
--     $$select public.expire_stale_calls();$$);
-- =============================================================================
DO $do$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_extension
    WHERE extname = 'pg_cron'
  ) THEN
    PERFORM cron.schedule(
      'expire-stale-calls',
      '* * * * *',
      $job$SELECT public.expire_stale_calls();$job$
    );
  END IF;
END
$do$;

