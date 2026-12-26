

create table public.comment_reports (
  id uuid primary key default gen_random_uuid(),
  comment_id uuid not null references public.post_comments(id) on delete cascade,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null check (char_length(btrim(reason)) between 1 and 500),
  created_at timestamptz not null default now(),
  unique (comment_id, reporter_id)
);

alter table public.comment_reports enable row level security;
revoke all on table public.comment_reports from anon, authenticated;

create function public.report_comment(p_comment_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_user uuid := auth.uid();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_comment public.post_comments%rowtype;
  v_post public.posts%rowtype;
begin
  if v_user is null then
    raise exception 'not_authenticated';
  end if;

  if char_length(v_reason) < 1 or char_length(v_reason) > 500 then
    raise exception 'invalid_reason';
  end if;

  select * into v_comment from public.post_comments
  where id = p_comment_id and deleted_at is null;

  if not found then
    raise exception 'comment_not_found';
  end if;

  select * into v_post from public.posts
  where id = v_comment.post_id and deleted_at is null;

  if not found
     or not public.post_visible_to(v_post.author_id, v_post.visibility, v_user)
     or exists (
       select 1 from public.blocked_users b
       where (b.blocker_id = v_user and b.blocked_id = v_comment.author_id)
          or (b.blocker_id = v_comment.author_id and b.blocked_id = v_user)
     ) then
    raise exception 'comment_not_found';
  end if;

  if v_comment.author_id = v_user then
    raise exception 'forbidden';
  end if;

  if (select count(*) from public.comment_reports
      where reporter_id = v_user and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'rate_limited';
  end if;

  insert into public.comment_reports (comment_id, reporter_id, reason)
  values (p_comment_id, v_user, v_reason)
  on conflict (comment_id, reporter_id) do nothing;
end;
$$;

revoke all on function public.report_comment(uuid, text) from public, anon;
grant execute on function public.report_comment(uuid, text) to authenticated;


