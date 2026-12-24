-- Tables ---------------------------------------------------------------
create table public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  content text,
  image_path text,
  visibility text not null default 'public' check (visibility in ('public', 'friends')),
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint posts_content_or_image check (
    (content is not null and char_length(btrim(content)) > 0) or image_path is not null
  ),
  constraint posts_content_max check (content is null or char_length(content) <= 5000),
  constraint posts_image_path_max check (image_path is null or char_length(image_path) <= 300)
);

create index posts_feed_idx on public.posts (created_at desc) where deleted_at is null;
create index posts_author_idx on public.posts (author_id, created_at desc);

create table public.post_reactions (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null default 'like' check (type = 'like'),
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table public.post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  content text not null check (char_length(btrim(content)) between 1 and 2000),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index post_comments_post_idx on public.post_comments (post_id, created_at);

create table public.post_reports (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null check (char_length(btrim(reason)) between 1 and 500),
  created_at timestamptz not null default now(),
  unique (post_id, reporter_id)
);

-- Aucun accès direct : RLS activée, aucune règle, aucun droit ----------
alter table public.posts enable row level security;
alter table public.post_reactions enable row level security;
alter table public.post_comments enable row level security;
alter table public.post_reports enable row level security;

revoke all on table public.posts from anon, authenticated;
revoke all on table public.post_reactions from anon, authenticated;
revoke all on table public.post_comments from anon, authenticated;
revoke all on table public.post_reports from anon, authenticated;

-- Visibilité (usage interne uniquement) --------------------------------
create or replace function public.post_visible_to(
  p_author_id uuid, p_visibility text, p_viewer_id uuid
)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select case
    when p_viewer_id is null then false
    when p_author_id = p_viewer_id then true
    when exists (
      select 1 from public.blocked_users b
      where (b.blocker_id = p_viewer_id and b.blocked_id = p_author_id)
         or (b.blocker_id = p_author_id and b.blocked_id = p_viewer_id)
    ) then false
    when p_visibility = 'public' then true
    else exists (
      select 1 from public.friendships f
      where f.status = 'accepted'
        and ((f.requester_id = p_viewer_id and f.addressee_id = p_author_id)
          or (f.requester_id = p_author_id and f.addressee_id = p_viewer_id))
    )
  end;
$$;

revoke all on function public.post_visible_to(uuid, text, uuid) from public, anon, authenticated;

-- Publier ---------------------------------------------------------------
create or replace function public.create_post(
  p_content text,
  p_image_path text default null,
  p_visibility text default 'public'
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_user uuid := auth.uid();
  v_content text := nullif(btrim(coalesce(p_content, '')), '');
  v_id uuid;
begin
  if v_user is null then
    raise exception 'not_authenticated';
  end if;

  if v_content is null and p_image_path is null then
    raise exception 'empty_post';
  end if;

  if v_content is not null and char_length(v_content) > 5000 then
    raise exception 'content_too_long';
  end if;

  -- Pour l'instant seules les publications publiques sont ouvertes.
  if p_visibility is distinct from 'public' then
    raise exception 'invalid_visibility';
  end if;

  if p_image_path is not null and (
    char_length(p_image_path) > 300
    or position('..' in p_image_path) > 0
    or p_image_path not like (v_user::text || '/%')
  ) then
    raise exception 'invalid_image_path';
  end if;

  if (select count(*) from public.posts
      where author_id = v_user and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'rate_limited';
  end if;

  insert into public.posts (author_id, content, image_path, visibility)
  values (v_user, v_content, p_image_path, 'public')
  returning id into v_id;

  return v_id;
end;
$$;

-- Supprimer sa publication ------------------------------------------------
create or replace function public.delete_post(p_post_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'not_authenticated';
  end if;

  update public.posts
  set deleted_at = now()
  where id = p_post_id and author_id = v_user and deleted_at is null;

  if not found then
    raise exception 'forbidden';
  end if;
end;
$$;

-- Réagir (bascule : retourne true si la réaction est maintenant active) ---
create or replace function public.toggle_reaction(p_post_id uuid)
returns boolean
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_user uuid := auth.uid();
  v_post public.posts%rowtype;
begin
  if v_user is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_post from public.posts
  where id = p_post_id and deleted_at is null;

  if not found or not public.post_visible_to(v_post.author_id, v_post.visibility, v_user) then
    raise exception 'post_not_found';
  end if;

  delete from public.post_reactions
  where post_id = p_post_id and user_id = v_user;

  if found then
    return false;
  end if;

  insert into public.post_reactions (post_id, user_id)
  values (p_post_id, v_user)
  on conflict do nothing;

  return true;
end;
$$;

-- Commenter -----------------------------------------------------------------
create or replace function public.add_comment(p_post_id uuid, p_content text)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_user uuid := auth.uid();
  v_content text := btrim(coalesce(p_content, ''));
  v_post public.posts%rowtype;
  v_id uuid;
begin
  if v_user is null then
    raise exception 'not_authenticated';
  end if;

  if char_length(v_content) < 1 or char_length(v_content) > 2000 then
    raise exception 'invalid_content';
  end if;

  select * into v_post from public.posts
  where id = p_post_id and deleted_at is null;

  if not found or not public.post_visible_to(v_post.author_id, v_post.visibility, v_user) then
    raise exception 'post_not_found';
  end if;

  if (select count(*) from public.post_comments
      where author_id = v_user and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'rate_limited';
  end if;

  insert into public.post_comments (post_id, author_id, content)
  values (p_post_id, v_user, v_content)
  returning id into v_id;

  return v_id;
end;
$$;

-- Supprimer un commentaire (le sien, ou n'importe lequel sur sa publication) --
create or replace function public.delete_comment(p_comment_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'not_authenticated';
  end if;

  update public.post_comments c
  set deleted_at = now()
  where c.id = p_comment_id
    and c.deleted_at is null
    and (
      c.author_id = v_user
      or exists (select 1 from public.posts p
                 where p.id = c.post_id and p.author_id = v_user)
    );

  if not found then
    raise exception 'forbidden';
  end if;
end;
$$;

-- Lire le fil ----------------------------------------------------------------
create or replace function public.get_feed(
  p_limit integer default 20,
  p_before timestamptz default null
)
returns table (
  id uuid,
  author_id uuid,
  author_username text,
  author_display_name text,
  author_avatar_url text,
  content text,
  image_path text,
  visibility text,
  created_at timestamptz,
  reaction_count bigint,
  comment_count bigint,
  reacted_by_me boolean
)
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'not_authenticated';
  end if;

  return query
  select
    p.id, p.author_id, pr.username, pr.display_name, pr.avatar_url,
    p.content, p.image_path, p.visibility, p.created_at,
    (select count(*) from public.post_reactions r where r.post_id = p.id),
    (select count(*) from public.post_comments c
      where c.post_id = p.id and c.deleted_at is null),
    exists (select 1 from public.post_reactions r2
            where r2.post_id = p.id and r2.user_id = v_user)
  from public.posts p
  join public.profiles pr on pr.id = p.author_id
  where p.deleted_at is null
    and (p_before is null or p.created_at < p_before)
    and public.post_visible_to(p.author_id, p.visibility, v_user)
  order by p.created_at desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
end;
$$;

-- Lire les commentaires ------------------------------------------------------
create or replace function public.get_post_comments(
  p_post_id uuid,
  p_limit integer default 50,
  p_after timestamptz default null
)
returns table (
  id uuid,
  post_id uuid,
  author_id uuid,
  author_username text,
  author_display_name text,
  author_avatar_url text,
  content text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_user uuid := auth.uid();
  v_post public.posts%rowtype;
begin
  if v_user is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_post from public.posts po
  where po.id = p_post_id and po.deleted_at is null;

  if not found or not public.post_visible_to(v_post.author_id, v_post.visibility, v_user) then
    raise exception 'post_not_found';
  end if;

  return query
  select c.id, c.post_id, c.author_id, pr.username, pr.display_name,
         pr.avatar_url, c.content, c.created_at
  from public.post_comments c
  join public.profiles pr on pr.id = c.author_id
  where c.post_id = p_post_id
    and c.deleted_at is null
    and (p_after is null or c.created_at > p_after)
    and (
      c.author_id = v_user
      or not exists (
        select 1 from public.blocked_users b
        where (b.blocker_id = v_user and b.blocked_id = c.author_id)
           or (b.blocker_id = c.author_id and b.blocked_id = v_user)
      )
    )
  order by c.created_at asc
  limit least(greatest(coalesce(p_limit, 50), 1), 100);
end;
$$;

-- Signaler ---------------------------------------------------------------------
create or replace function public.report_post(p_post_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_user uuid := auth.uid();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_post public.posts%rowtype;
begin
  if v_user is null then
    raise exception 'not_authenticated';
  end if;

  if char_length(v_reason) < 1 or char_length(v_reason) > 500 then
    raise exception 'invalid_reason';
  end if;

  select * into v_post from public.posts
  where id = p_post_id and deleted_at is null;

  if not found or not public.post_visible_to(v_post.author_id, v_post.visibility, v_user) then
    raise exception 'post_not_found';
  end if;

  insert into public.post_reports (post_id, reporter_id, reason)
  values (p_post_id, v_user, v_reason)
  on conflict (post_id, reporter_id) do nothing;
end;
$$;

-- Droits d'exécution ----------------------------------------------------------
revoke all on function public.create_post(text, text, text) from public, anon;
revoke all on function public.delete_post(uuid) from public, anon;
revoke all on function public.toggle_reaction(uuid) from public, anon;
revoke all on function public.add_comment(uuid, text) from public, anon;
revoke all on function public.delete_comment(uuid) from public, anon;
revoke all on function public.get_feed(integer, timestamptz) from public, anon;
revoke all on function public.get_post_comments(uuid, integer, timestamptz) from public, anon;
revoke all on function public.report_post(uuid, text) from public, anon;

grant execute on function public.create_post(text, text, text) to authenticated;
grant execute on function public.delete_post(uuid) to authenticated;
grant execute on function public.toggle_reaction(uuid) to authenticated;
grant execute on function public.add_comment(uuid, text) to authenticated;
grant execute on function public.delete_comment(uuid) to authenticated;
grant execute on function public.get_feed(integer, timestamptz) to authenticated;
grant execute on function public.get_post_comments(uuid, integer, timestamptz) to authenticated;
grant execute on function public.report_post(uuid, text) to authenticated;

-- Photos des publications ---------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('post-images', 'post-images', true, 5242880,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "post_images_insert_own_folder" on storage.objects
for insert to authenticated
with check (
  bucket_id = 'post-images'
  and (storage.foldername(name))[1] = auth.uid()::text
);

create policy "post_images_delete_own_folder" on storage.objects
for delete to authenticated
using (
  bucket_id = 'post-images'
  and (storage.foldername(name))[1] = auth.uid()::text
);

