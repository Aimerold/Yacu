

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule(
      'cleanup-post-images',
      '30 3 * * *',
      'select public.yacu_trigger_post_image_cleanup()'
    );
  end if;
end;
$$;


