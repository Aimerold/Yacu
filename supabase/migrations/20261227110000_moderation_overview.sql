

create schema if not exists moderation;
revoke all on schema moderation from public, anon, authenticated;

create or replace view moderation.reports_overview
with (security_invoker = true) as
select
  'post'::text as kind,
  r.id as report_id,
  r.created_at,
  r.reason,
  rp.username as reporter_username,
  p.id as post_id,
  null::uuid as comment_id,
  ap.username as author_username,
  p.author_id,
  p.content,
  p.image_path,
  (p.deleted_at is not null) as already_hidden
from public.post_reports r
join public.posts p on p.id = r.post_id
join public.profiles ap on ap.id = p.author_id
join public.profiles rp on rp.id = r.reporter_id
union all
select
  'comment',
  r.id,
  r.created_at,
  r.reason,
  rp.username,
  c.post_id,
  c.id,
  ac.username,
  c.author_id,
  c.content,
  null::text,
  (c.deleted_at is not null)
from public.comment_reports r
join public.post_comments c on c.id = r.comment_id
join public.profiles ac on ac.id = c.author_id
join public.profiles rp on rp.id = r.reporter_id;

revoke all on moderation.reports_overview from public, anon, authenticated;

