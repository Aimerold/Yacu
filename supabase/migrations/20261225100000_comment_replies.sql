

-- Réponses aux commentaires + suppression réservée à l'auteur
alter table public.post_comments
  add column parent_id uuid references public.post_comments(id) on delete cascade;

create index post_comments_parent_idx
  on public.post_comments (parent_id) where parent_id is not null;

drop function public.add_comment(uuid, text);
drop function public.get_post_comments(uuid, integer, timestamptz);

create function public.add_comment(
  p_post_id uuid, p_content text, p_parent_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_user uuid := auth.uid();
  v_content text := btrim(coalesce(p_content, ''));
  v_post public.posts%rowtype;
  v_parent public.post_comments%rowtype;
  v_parent_id uuid := null;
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

  if p_parent_id is not null then
    select * into v_parent from public.post_comments
    where id = p_parent_id and post_id = p_post_id and deleted_at is null;

    if not found or exists (
      select 1 from public.blocked_users b
      where (b.blocker_id = v_user and b.blocked_id = v_parent.author_id)
         or (b.blocker_id = v_parent.author_id and b.blocked_id = v_user)
    ) then
      raise exception 'comment_not_found';
    end if;

    -- une réponse à une réponse reste rattachée au commentaire principal
    v_parent_id := coalesce(v_parent.parent_id, v_parent.id);
  end if;

  if (select count(*) from public.post_comments
      where author_id = v_user and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'rate_limited';
  end if;

  insert into public.post_comments (post_id, author_id, content, parent_id)
  values (p_post_id, v_user, v_content, v_parent_id)
  returning id into v_id;

  return v_id;
end;
$$;

create function public.get_post_comments(
  p_post_id uuid,
  p_limit integer default 50,
  p_after timestamptz default null
)
returns table (
  id uuid,
  post_id uuid,
  parent_id uuid,
  author_id uuid,
  author_username text,
  author_display_name text,
  author_avatar_url text,
  content text,
  is_deleted boolean,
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
  select c.id, c.post_id, c.parent_id,
         case when c.deleted_at is null then c.author_id end,
         case when c.deleted_at is null then pr.username end,
         case when c.deleted_at is null then pr.display_name end,
         case when c.deleted_at is null then pr.avatar_url end,
         case when c.deleted_at is null then c.content end,
         (c.deleted_at is not null),
         c.created_at
  from public.post_comments c
  join public.profiles pr on pr.id = c.author_id
  where c.post_id = p_post_id
    and (p_after is null or c.created_at > p_after)
    and (
      (c.deleted_at is null and (
        c.author_id = v_user
        or not exists (
          select 1 from public.blocked_users b
          where (b.blocker_id = v_user and b.blocked_id = c.author_id)
             or (b.blocker_id = c.author_id and b.blocked_id = v_user)
        )
      ))
      or
      -- commentaire supprimé gardé comme repère tant qu'il a des réponses
      (c.deleted_at is not null and c.parent_id is null and exists (
        select 1 from public.post_comments r
        where r.parent_id = c.id and r.deleted_at is null
      ))
    )
  order by c.created_at asc
  limit least(greatest(coalesce(p_limit, 50), 1), 100);
end;
$$;

-- Seul l'auteur supprime son commentaire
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
    and c.author_id = v_user
    and c.deleted_at is null;

  if not found then
    raise exception 'forbidden';
  end if;
end;
$$;

revoke all on function public.add_comment(uuid, text, uuid) from public, anon;
revoke all on function public.get_post_comments(uuid, integer, timestamptz) from public, anon;
grant execute on function public.add_comment(uuid, text, uuid) to authenticated;
grant execute on function public.get_post_comments(uuid, integer, timestamptz) to authenticated;

