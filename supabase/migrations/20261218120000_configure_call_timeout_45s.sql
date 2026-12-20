-- =============================================================================
-- Durée maximale de sonnerie : 45 secondes, garantie côté serveur.
-- =============================================================================
-- Le client déclenche aussi un timeout à 45 s quand il est au premier plan,
-- mais ce mécanisme serveur est la source de vérité : il marque comme
-- `missed` (raison `timeout`) tout appel toujours en `ringing` depuis plus
-- de 45 secondes, même si :
--   - l'appelant ou le destinataire a tué l'application ;
--   - le téléphone a perdu sa connexion Internet ;
--   - le processus JavaScript est arrêté.
--
-- La transition est atomique : le `where status = 'ringing'` empêche qu'un
-- appel déjà accepté (`accepted`) soit écrasé par un timeout retardé.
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
    and created_at < now() - interval '45 seconds';

  get diagnostics v_updated = row_count;

  return v_updated;
end;
$$;

-- Droit d'exécution uniquement pour les rôles authentifiés et service_role.
-- Exécution réservée au propriétaire et au service_role.
revoke all on function public.expire_stale_calls()
from public, anon, authenticated;

grant execute on function public.expire_stale_calls()
to service_role;
-- Planification automatique toutes les 15 secondes avec pg_cron/Supabase Cron,
-- si l'extension est disponible. Cela garantit un délai maximal proche de 45 s.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_extension
    WHERE extname = 'pg_cron'
  ) THEN
    -- `cron.schedule` remplace un job existant de même nom.
    PERFORM cron.schedule(
      'expire-stale-calls',
      '15 seconds',
      $job$SELECT public.expire_stale_calls();$job$
    );
  END IF;
END
$$;
