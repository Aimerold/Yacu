

create table public.user_consents (
  user_id uuid not null references public.profiles(id) on delete cascade,
  document text not null check (document in ('terms', 'privacy')),
  version text not null check (version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  accepted_at timestamptz not null default now(),
  primary key (user_id, document, version)
);

alter table public.user_consents enable row level security;
revoke all on table public.user_consents from anon, authenticated;

create function public.accept_legal(p_version text)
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

  if p_version is null or p_version !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'invalid_version';
  end if;

  insert into public.user_consents (user_id, document, version)
  values (v_user, 'terms', p_version), (v_user, 'privacy', p_version)
  on conflict do nothing;
end;
$$;

create function public.get_my_legal_acceptance()
returns table (document text, version text, accepted_at timestamptz)
language plpgsql
stable
security definer
set search_path to ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  return query
  select c.document, c.version, c.accepted_at
  from public.user_consents c
  where c.user_id = auth.uid()
  order by c.accepted_at desc;
end;
$$;

revoke all on function public.accept_legal(text) from public, anon;
revoke all on function public.get_my_legal_acceptance() from public, anon;
grant execute on function public.accept_legal(text) to authenticated;
grant execute on function public.get_my_legal_acceptance() to authenticated;


