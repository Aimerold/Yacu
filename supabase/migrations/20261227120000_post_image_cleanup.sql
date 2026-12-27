

-- Photos à supprimer : publications supprimées depuis plus de p_older_than,
-- ou fichiers que plus aucune publication ne référence (téléversement raté,
-- compte supprimé). Réservé au service_role.
create or replace function public.get_orphan_post_images(
  p_older_than interval default '24 hours',
  p_limit integer default 100
)
returns table (name text)
language sql
stable
security definer
set search_path to ''
as $$
  select o.name
  from storage.objects o
  where o.bucket_id = 'post-images'
    and o.name not like '%.emptyFolderPlaceholder'
    and (
      exists (
        select 1 from public.posts p
        where p.image_path = o.name
          and p.deleted_at is not null
          and p.deleted_at < now() - p_older_than
      )
      or (
        not exists (select 1 from public.posts p where p.image_path = o.name)
        and o.created_at < now() - p_older_than
      )
    )
  order by o.created_at
  limit least(greatest(coalesce(p_limit, 100), 1), 200);
$$;

revoke all on function public.get_orphan_post_images(interval, integer)
  from public, anon, authenticated;
grant execute on function public.get_orphan_post_images(interval, integer)
  to service_role;

-- Appelée par la tâche planifiée : déclenche l'Edge Function (mêmes secrets
-- Vault que les notifications d'appel).
create or replace function public.yacu_trigger_post_image_cleanup()
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_api_key text;
  v_secret text;
  v_url text;
begin
  select decrypted_secret into v_api_key
  from vault.decrypted_secrets where name = 'yacu_edge_functions';
  select decrypted_secret into v_secret
  from vault.decrypted_secrets where name = 'yacu_webhook_secret';
  select decrypted_secret into v_url
  from vault.decrypted_secrets where name = 'yacu_project_url';

  if v_api_key is null or v_secret is null or v_url is null then
    raise exception 'Vault secrets missing for post image cleanup';
  end if;

  perform net.http_post(
    url := v_url || '/functions/v1/cleanup-post-images',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', v_api_key,
      'x-webhook-secret', v_secret
    ),
    body := '{}'::jsonb
  );
end;
$$;

revoke all on function public.yacu_trigger_post_image_cleanup()
  from public, anon, authenticated;


  