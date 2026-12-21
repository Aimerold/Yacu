SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."can_send_conversation_topic"(text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."can_use_conversation_topic"(text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."cancel_friend_request"(uuid) FROM "anon";

REVOKE ALL ON FUNCTION "public"."chat_image_conversation_id"(text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."conversation_has_block"(uuid) FROM "anon";

REVOKE ALL ON FUNCTION "public"."create_default_user_settings"() FROM "anon";

REVOKE ALL ON FUNCTION "public"."create_default_user_settings"() FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."create_direct_conversation"(uuid) FROM "anon";

REVOKE ALL ON FUNCTION "public"."delete_message"(uuid) FROM "anon";

REVOKE ALL ON FUNCTION "public"."edit_message"(uuid, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."friendships_remove_on_block"() FROM "anon";

REVOKE ALL ON FUNCTION "public"."friendships_remove_on_block"() FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."friendships_set_updated_at"() FROM "anon";

REVOKE ALL ON FUNCTION "public"."friendships_set_updated_at"() FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."get_peer_receipts"(uuid) FROM "anon";

REVOKE ALL ON FUNCTION "public"."get_presence"(uuid[]) FROM "anon";

REVOKE ALL ON FUNCTION "public"."is_conversation_member"(uuid) FROM "anon";

REVOKE ALL ON FUNCTION "public"."mark_conversation_read"(uuid) FROM "anon";

REVOKE ALL ON FUNCTION "public"."register_device_token"(text, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."register_push_token"(text, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."remove_friend"(uuid) FROM "anon";

REVOKE ALL ON FUNCTION "public"."respond_friend_request"(uuid, boolean) FROM "anon";

REVOKE ALL ON FUNCTION "public"."search_users"(text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."send_friend_request"(uuid) FROM "anon";

REVOKE ALL ON FUNCTION "public"."touch_presence"() FROM "anon";

REVOKE ALL ON FUNCTION "public"."update_call_status"(uuid, text) FROM "anon";

REVOKE ALL ON TABLE "public"."blocked_users" FROM "anon";

REVOKE ALL ON TABLE "public"."calls" FROM "anon";

REVOKE ALL ON TABLE "public"."conversation_members" FROM "anon";

REVOKE ALL ON TABLE "public"."conversations" FROM "anon";

REVOKE ALL ON TABLE "public"."friendships" FROM "anon";

REVOKE ALL ON TABLE "public"."messages" FROM "anon";

REVOKE ALL ON TABLE "public"."push_deliveries" FROM "anon";

REVOKE ALL ON TABLE "public"."push_deliveries" FROM "authenticated";

REVOKE ALL ON TABLE "public"."reports" FROM "anon";

REVOKE ALL ON TABLE "public"."user_presence" FROM "anon";

REVOKE ALL ON TABLE "public"."user_presence" FROM "authenticated";

REVOKE ALL ON TABLE "public"."user_settings" FROM "anon";

DROP FUNCTION "public"."get_conversation_overview"();

DROP FUNCTION "public"."mark_all_delivered"();

ALTER TABLE "public"."conversations"
  ADD COLUMN "last_read_at_a" timestamp WITH time zone;

ALTER TABLE "public"."conversations"
  ADD COLUMN "last_read_at_b" timestamp WITH time zone;

ALTER TABLE "public"."profiles"
  ADD COLUMN "full_name" text;

ALTER TABLE "public"."profiles"
  ADD COLUMN "last_seen_at" timestamp WITH time zone;

CREATE OR REPLACE FUNCTION public.add_group_members (
  p_conversation_id uuid,
  p_user_ids        uuid[]
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
begin
  if not exists (
    select 1
    from public.conversation_members
    where conversation_id = p_conversation_id
      and user_id = auth.uid()
      and role = 'admin'
  ) then
    raise exception 'forbidden';
  end if;

  insert into public.conversation_members (
    conversation_id,
    user_id,
    role
  )
  select
    p_conversation_id,
    user_id,
    'member'
  from unnest(p_user_ids) as user_id
  on conflict (conversation_id, user_id) do nothing;
end;
$function$;

CREATE OR REPLACE FUNCTION public.can_send_conversation_topic (
  p_topic text
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
  select case
    when public.can_use_conversation_topic(p_topic)
    then not public.conversation_has_block(substr(p_topic, 14)::uuid)
    else false
  end;
$function$;

CREATE OR REPLACE FUNCTION public.can_use_conversation_topic (
  p_topic text
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
  select case
    when p_topic ~* '^conversation:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then public.is_conversation_member(substr(p_topic, 14)::uuid)
    else false
  end;
$function$;

CREATE OR REPLACE FUNCTION public.chat_image_conversation_id (
  p_name text
)
  RETURNS uuid
  LANGUAGE sql
  STABLE
  SET search_path TO 'public'
  AS $function$
  select case
    when (storage.foldername(p_name))[1]
         ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then ((storage.foldername(p_name))[1])::uuid
    else null
  end;
$function$;

CREATE OR REPLACE FUNCTION public.conversation_has_block (
  p_conversation_id uuid
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
  select exists (
    select 1
    from public.conversations c
    join public.blocked_users b
      on (b.blocker_id = c.user_a_id and b.blocked_id = c.user_b_id)
      or (b.blocker_id = c.user_b_id and b.blocked_id = c.user_a_id)
    where c.id = p_conversation_id
      and auth.uid() in (c.user_a_id, c.user_b_id)
  );
$function$;

CREATE OR REPLACE FUNCTION public.create_default_user_settings()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
begin
  insert into public.user_settings (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_direct_conversation (
  p_other_user_id uuid
)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
declare
  v_me uuid := auth.uid();
  v_a  uuid;
  v_b  uuid;
  v_id uuid;
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;

  if p_other_user_id is null or p_other_user_id = v_me then
    raise exception 'invalid_user';
  end if;

  if not exists (select 1 from public.profiles where id = p_other_user_id) then
    raise exception 'user_not_found';
  end if;

  -- normalisation de la paire
  if v_me < p_other_user_id then
    v_a := v_me;
    v_b := p_other_user_id;
  else
    v_a := p_other_user_id;
    v_b := v_me;
  end if;

  insert into public.conversations (user_a_id, user_b_id, created_by)
  values (v_a, v_b, v_me)
  on conflict (user_a_id, user_b_id) do nothing
  returning id into v_id;

  -- la conversation existait déjà : on la récupère
  if v_id is null then
    select id into v_id
    from public.conversations
    where user_a_id = v_a and user_b_id = v_b;
  end if;

  insert into public.conversation_members (conversation_id, user_id)
  values (v_id, v_a), (v_id, v_b)
  on conflict do nothing;

  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_group (
  p_name       text,
  p_member_ids uuid[]
)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
declare
  v_user_id uuid;
  v_conversation_id uuid;
  v_member_id uuid;
begin
  v_user_id := auth.uid();

  if v_user_id is null then
    raise exception 'Utilisateur non connecté.';
  end if;

  if p_name is null or length(trim(p_name)) < 2 then
    raise exception 'Le nom du groupe doit contenir au moins 2 caractères.';
  end if;

  if p_member_ids is null or array_length(p_member_ids, 1) = 0 then
    raise exception 'Sélectionne au moins un membre.';
  end if;

  insert into public.conversations (
    type,
    name,
    created_by,
    is_active
  )
  values (
    'group',
    trim(p_name),
    v_user_id,
    true
  )
  returning id into v_conversation_id;

  insert into public.conversation_members (
    conversation_id,
    user_id,
    role
  )
  values (
    v_conversation_id,
    v_user_id,
    'admin'
  );

  foreach v_member_id in array p_member_ids
  loop
    if v_member_id <> v_user_id then
      insert into public.conversation_members (
        conversation_id,
        user_id,
        role
      )
      values (
        v_conversation_id,
        v_member_id,
        'member'
      )
      on conflict do nothing;
    end if;
  end loop;

  return v_conversation_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.delete_message (
  p_message_id uuid
)
  RETURNS public.messages
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
declare
  v_me  uuid := auth.uid();
  v_msg public.messages;
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_msg
  from public.messages
  where id = p_message_id
  for update;

  if not found or v_msg.sender_id <> v_me then
    raise exception 'forbidden';
  end if;

  -- déjà supprimé : opération idempotente
  if v_msg.deleted_at is not null then
    return v_msg;
  end if;

  update public.messages
  set deleted_at = now(),
      content = null
  where id = p_message_id
  returning * into v_msg;

  return v_msg;
end;
$function$;

CREATE OR REPLACE FUNCTION public.device_tokens_set_updated_at()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO 'public'
  AS $function$
begin
  new.updated_at := now();
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.edit_message (
  p_message_id uuid,
  p_content    text
)
  RETURNS public.messages
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
declare
  v_me      uuid := auth.uid();
  v_msg     public.messages;
  v_content text := btrim(coalesce(p_content, ''));
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;

  if char_length(v_content) < 1 or char_length(v_content) > 5000 then
    raise exception 'invalid_content';
  end if;

  select * into v_msg
  from public.messages
  where id = p_message_id
  for update;

  if not found or v_msg.sender_id <> v_me then
    raise exception 'forbidden';
  end if;

  if not public.is_conversation_member(v_msg.conversation_id) then
    raise exception 'forbidden';
  end if;

  if v_msg.deleted_at is not null or v_msg.type <> 'text' then
    raise exception 'not_editable';
  end if;

  if v_msg.created_at < now() - interval '15 minutes' then
    raise exception 'edit_window_expired';
  end if;

  if public.conversation_has_block(v_msg.conversation_id) then
    raise exception 'forbidden';
  end if;

  update public.messages
  set content = v_content,
      edited_at = now()
  where id = p_message_id
  returning * into v_msg;

  return v_msg;
end;
$function$;

CREATE OR REPLACE FUNCTION public.end_call (
  p_call_id    uuid,
  p_status     text,
  p_end_reason text DEFAULT NULL::text
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  v_call public.calls%rowtype;
  v_user_id uuid;
  v_reason text;
begin
  v_user_id := auth.uid();

  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_call
  from public.calls
  where id = p_call_id;

  if not found then
    raise exception 'call_not_found';
  end if;

  if v_call.caller_id <> v_user_id and v_call.callee_id <> v_user_id then
    raise exception 'forbidden';
  end if;

  -- Idempotence : l'appel est deja termine
  if v_call.status in ('declined', 'missed', 'ended', 'failed', 'cancelled', 'busy') then
    return;
  end if;

  -- Un appel deja accepte ne peut pas redevenir manque, decline ou annule.
  -- Seules les fins d'appel (ended, failed) sont autorisees depuis 'accepted'.
  if v_call.status = 'accepted' and p_status not in ('ended', 'failed') then
    raise exception 'call_already_accepted';
  end if;

  -- Seul le statut 'accepted' doit passer par update_call_status
  if p_status = 'accepted' then
    raise exception 'use_update_call_status_for_accepted';
  end if;

  -- Seul le destinataire peut decliner
  if p_status = 'declined' and v_call.callee_id <> v_user_id then
    raise exception 'forbidden';
  end if;

  -- Normalisation : 'cancelled' est un statut local uniquement ; en base on garde 'missed'
  v_reason := p_end_reason;

  if p_status = 'cancelled' then
    v_reason := coalesce(v_reason, 'cancelled');
  end if;

  -- Validation de la raison de fin
  if v_reason is not null and v_reason not in ('hangup', 'missed', 'cancelled', 'declined', 'busy', 'network', 'timeout') then
    raise exception 'invalid_end_reason';
  end if;

  -- Valeurs par defaut coherentes avec le statut
  if v_reason is null then
    v_reason := case p_status
      when 'declined' then 'declined'
      when 'busy' then 'busy'
      when 'failed' then 'network'
      when 'missed' then 'timeout'
      when 'ended' then 'hangup'
      else 'hangup'
    end;
  end if;

  update public.calls
  set status = case
        when p_status = 'cancelled' then 'missed'
        else p_status
      end,
      end_reason = v_reason,
      ended_at = coalesce(ended_at, now())
  where id = p_call_id
  returning * into v_call;

  -- Creer le message call_log une seule fois
  perform public.create_call_log_message(p_call_id);
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_conversation_overview()
  RETURNS TABLE (
    conv_id        uuid,
    last_id        uuid,
    last_type      text,
    last_content   text,
    last_sender_id uuid,
    last_at        timestamp with time zone,
    unread_count   bigint
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  AS $function$
DECLARE
  v_user_id uuid;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  RETURN QUERY
  SELECT
    c.id AS conv_id,
    lm.id AS last_id,
    lm.type AS last_type,
    lm.content AS last_content,
    lm.sender_id AS last_sender_id,
    lm.created_at AS last_at,
    (
      SELECT COUNT(*)
      FROM public.messages m
      WHERE m.conversation_id = c.id
        AND m.sender_id <> v_user_id
        AND m.deleted_at IS NULL
        AND (
          (cm.last_read_at IS NULL OR m.created_at > cm.last_read_at)
        )
    ) AS unread_count
  FROM public.conversations c
  JOIN public.conversation_members cm
    ON cm.conversation_id = c.id
    AND cm.user_id = v_user_id
  LEFT JOIN LATERAL (
    SELECT id, type, content, sender_id, created_at
    FROM public.messages
    WHERE conversation_id = c.id
      AND deleted_at IS NULL
    ORDER BY created_at DESC
    LIMIT 1
  ) lm ON true
  WHERE c.is_active = true;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."get_conversation_overview"() FROM PUBLIC, "anon";

CREATE OR REPLACE FUNCTION public.get_group_members (
  p_conversation_id uuid
)
  RETURNS TABLE (
    user_id      uuid,
    username     text,
    display_name text,
    avatar_url   text,
    role         text,
    joined_at    timestamp with time zone
  )
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
  select
    cm.user_id,
    p.username,
    p.display_name,
    p.avatar_url,
    cm.role,
    cm.joined_at
  from public.conversation_members cm
  join public.profiles p on p.id = cm.user_id
  where cm.conversation_id = p_conversation_id
    and public.is_conversation_member(p_conversation_id)
  order by
    case when cm.role = 'admin' then 0 else 1 end,
    p.display_name nulls last,
    p.username;
$function$;

CREATE OR REPLACE FUNCTION public.get_presence (
  p_user_ids uuid[]
)
  RETURNS TABLE (
    target_id    uuid,
    is_online    boolean,
    last_seen_at timestamp with time zone
  )
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
declare
  v_me uuid := auth.uid();
  v_me_shows_last_seen boolean;
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;

  select coalesce(s.show_last_seen, true)
  into v_me_shows_last_seen
  from (select 1) as one
  left join public.user_settings s on s.user_id = v_me;

  return query
  select
    t.id,
    (
      coalesce(ts.show_online_status, true)
      and p.last_active_at is not null
      and p.last_active_at > now() - interval '60 seconds'
    ),
    case
      when not v_me_shows_last_seen then null
      when not coalesce(ts.show_last_seen, true) then null
      when p.last_active_at is null then null
      when coalesce(ts.show_online_status, true)
           and p.last_active_at > now() - interval '60 seconds' then null
      when coalesce(ts.show_online_status, true) then p.last_active_at
      else least(p.last_active_at, now() - interval '1 minute')
    end
  from unnest(p_user_ids[1:50]) as t(id)
  left join public.user_settings ts on ts.user_id = t.id
  left join public.user_presence p on p.user_id = t.id
  where t.id <> v_me
    and exists (
      select 1
      from public.conversation_members a
      join public.conversation_members b on b.conversation_id = a.conversation_id
      where a.user_id = v_me and b.user_id = t.id
    )
    and not exists (
      select 1
      from public.blocked_users bu
      where (bu.blocker_id = v_me and bu.blocked_id = t.id)
         or (bu.blocker_id = t.id and bu.blocked_id = v_me)
    );
end;
$function$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  AS $function$
BEGIN
  INSERT INTO public.profiles (id, username, display_name, full_name)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'username', 'user_' || substr(NEW.id::text, 1, 8)),
    COALESCE(NEW.raw_user_meta_data->>'display_name', 'Nouvel utilisateur'),
    COALESCE(NEW.raw_user_meta_data->>'full_name', 'Nouvel utilisateur')
  );
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.handle_new_yacu_user()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  AS $function$
DECLARE
  chosen_username text;
BEGIN
  -- Prendre le username depuis les métadonnées, ou en générer un unique
  chosen_username := COALESCE(
    NEW.raw_user_meta_data ->> 'username',
    'user_' || substr(NEW.id::text, 1, 8)
  );

  -- Insérer le profil (ON CONFLICT pour éviter les erreurs si le profil existe déjà)
  INSERT INTO public.profiles (id, username, display_name, full_name)
  VALUES (
    NEW.id,
    chosen_username,
    COALESCE(NEW.raw_user_meta_data ->> 'display_name', chosen_username),
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', NEW.raw_user_meta_data ->> 'display_name', chosen_username)
  )
  ON CONFLICT (id) DO UPDATE SET
    username = EXCLUDED.username,
    display_name = EXCLUDED.display_name,
    full_name = EXCLUDED.full_name;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.is_conversation_member (
  p_conversation_id uuid
)
  RETURNS boolean
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
  select exists (
    select 1
    from public.conversation_members cm
    where cm.conversation_id = p_conversation_id
      and cm.user_id = auth.uid()
  );
$function$;

CREATE OR REPLACE FUNCTION public.is_valid_avatar_url (
  p_url  text,
  p_user uuid
)
  RETURNS boolean
  LANGUAGE sql
  IMMUTABLE
  SET search_path TO 'public'
  AS $function$
  select
    p_url is null
    or p_url ~ (
      '^https://mifbrotcmhapuwgsvwjh\.supabase\.co/storage/v1/object/public/avatars/'
      || p_user::text
      || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'
    );
$function$;

CREATE OR REPLACE FUNCTION public.leave_group (
  p_conversation_id uuid
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
begin
  if not exists (
    select 1
    from public.conversations
    where id = p_conversation_id
      and type = 'group'
      and is_active = true
  ) then
    raise exception 'not_found';
  end if;

  delete from public.conversation_members
  where conversation_id = p_conversation_id
    and user_id = auth.uid();
end;
$function$;

CREATE OR REPLACE FUNCTION public.mark_all_delivered()
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  AS $function$
DECLARE
  v_user_id uuid;
BEGIN
  v_user_id := auth.uid();
  
  UPDATE public.conversation_members
  SET last_delivered_at = now()
  WHERE user_id = v_user_id
    AND (last_delivered_at IS NULL OR last_delivered_at < now());
END;
$function$;

REVOKE ALL ON FUNCTION "public"."mark_all_delivered"() FROM PUBLIC, "anon";

CREATE OR REPLACE FUNCTION public.register_device_token (
  p_token    text,
  p_platform text
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  if p_token is null or p_token !~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]+\]$' then
    raise exception 'invalid_token';
  end if;

  if p_platform is null or p_platform not in ('android', 'ios') then
    raise exception 'invalid_platform';
  end if;

  -- ✅ NOUVEAU : un seul appareil par utilisateur.
  -- Supprime les anciens tokens de ce user avant d'insérer le nouveau.
  delete from public.device_tokens
   where user_id = auth.uid()
     and expo_push_token <> p_token;

  insert into public.device_tokens (user_id, expo_push_token, platform)
  values (auth.uid(), p_token, p_platform)
  on conflict (expo_push_token) do update
    set user_id = excluded.user_id,
        platform = excluded.platform;
end;
$function$;

CREATE OR REPLACE FUNCTION public.remove_group_member (
  p_conversation_id uuid,
  p_user_id         uuid
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
begin
  if not exists (
    select 1
    from public.conversation_members
    where conversation_id = p_conversation_id
      and user_id = auth.uid()
      and role = 'admin'
  ) then
    raise exception 'forbidden';
  end if;

  if not exists (
    select 1
    from public.conversation_members
    where conversation_id = p_conversation_id
      and user_id = p_user_id
  ) then
    raise exception 'not_found';
  end if;

  delete from public.conversation_members
  where conversation_id = p_conversation_id
    and user_id = p_user_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.search_users (
  p_term text
)
  RETURNS TABLE (
    id           uuid,
    username     text,
    display_name text,
    avatar_url   text,
    bio          text
  )
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
declare
  v_me      uuid := auth.uid();
  v_term    text := btrim(coalesce(p_term, ''));
  v_pattern text;
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;

  -- Moins de 2 ou plus de 50 caractères : aucun résultat (évite l'extraction massive)
  if char_length(v_term) < 2 or char_length(v_term) > 50 then
    return;
  end if;

  -- Les jokers saisis par l'utilisateur sont neutralisés
  v_pattern := replace(replace(replace(v_term, '\', '\\'), '%', '\%'), '_', '\_');

  return query
  select p.id, p.username, p.display_name, p.avatar_url, p.bio
  from public.profiles p
  where p.id <> v_me
    and (
      p.username ilike (v_pattern || '%') escape '\'
      or p.display_name ilike (v_pattern || '%') escape '\'
      or p.display_name ilike ('% ' || v_pattern || '%') escape '\'
    )
    -- ni les personnes que j'ai bloquées, ni celles qui m'ont bloqué
    and not exists (
      select 1
      from public.blocked_users b
      where (b.blocker_id = v_me and b.blocked_id = p.id)
         or (b.blocker_id = p.id and b.blocked_id = v_me)
    )
  order by
    (lower(p.username) = lower(v_term)) desc,
    (p.username ilike (v_pattern || '%') escape '\') desc,
    p.username
  limit 20;
end;
$function$;

CREATE OR REPLACE FUNCTION public.touch_presence()
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  AS $function$
DECLARE
  v_user_id uuid;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  UPDATE public.profiles
  SET last_seen_at = now()
  WHERE id = v_user_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_call_status (
  p_call_id    uuid,
  p_new_status text
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  v_call public.calls%rowtype;
  v_user_id uuid;
begin
  v_user_id := auth.uid();

  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_call
  from public.calls
  where id = p_call_id;

  if not found then
    raise exception 'call_not_found';
  end if;

  if v_call.caller_id <> v_user_id and v_call.callee_id <> v_user_id then
    raise exception 'forbidden';
  end if;

  if v_call.status in ('declined', 'missed', 'ended', 'failed', 'cancelled', 'busy') then
    raise exception 'call_already_finished';
  end if;

  if p_new_status = 'accepted' then
    -- Un appel deja accepte ne peut pas etre reaccepte (evite que started_at
    -- soit ecrase par une double acceptation et que le minuteur redemarre).
    if v_call.status = 'accepted' then
      raise exception 'call_already_accepted';
    end if;

    if v_call.status <> 'ringing' or v_call.callee_id <> v_user_id then
      raise exception 'forbidden';
    end if;

    update public.calls
    set status = 'accepted',
        started_at = now()
    where id = p_call_id;

    return;
  end if;

  -- Les autres statuts terminaux passent par end_call
  perform public.end_call(p_call_id, p_new_status, null);
end;
$function$;

CREATE OR REPLACE FUNCTION public.update_group (
  p_conversation_id uuid,
  p_name            text,
  p_avatar_url      text
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
begin
  if not exists (
    select 1
    from public.conversation_members
    where conversation_id = p_conversation_id
      and user_id = auth.uid()
      and role = 'admin'
  ) then
    raise exception 'forbidden';
  end if;

  update public.conversations
  set
    name = p_name,
    avatar_url = p_avatar_url
  where id = p_conversation_id
    and type = 'group';
end;
$function$;

CREATE OR REPLACE FUNCTION public.user_settings_set_updated_at()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO 'public'
  AS $function$
begin
  new.updated_at := now();
  return new;
end;
$function$;

CREATE TRIGGER user_settings_updated_at
  BEFORE UPDATE ON public.user_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.user_settings_set_updated_at();

CREATE POLICY "Profiles are viewable by authenticated users" ON "public"."profiles"
  FOR SELECT
  TO "authenticated"
  USING (true);

ALTER PUBLICATION "supabase_realtime" ADD TABLE "public"."calls";

ALTER PUBLICATION "supabase_realtime" ADD TABLE "public"."friendships";

ALTER PUBLICATION "supabase_realtime" ADD TABLE "public"."messages";

GRANT EXECUTE ON FUNCTION "public"."get_conversation_overview"() TO "authenticated";

REVOKE ALL ON FUNCTION "public"."get_conversation_overview"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."get_conversation_overview"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."get_conversation_overview"() TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."handle_new_user"() TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."handle_new_user"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."handle_new_user"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."handle_new_user"() TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."mark_all_delivered"() TO "authenticated";

REVOKE ALL ON FUNCTION "public"."mark_all_delivered"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."mark_all_delivered"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."mark_all_delivered"() TO "service_role";

REVOKE ALL ON TABLE "public"."blocked_users" FROM "authenticated";

REVOKE ALL ("blocked_id") ON TABLE "public"."blocked_users" FROM "authenticated";

GRANT INSERT ("blocked_id") ON TABLE "public"."blocked_users" TO "authenticated";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "public"."blocked_users" TO "authenticated";

REVOKE ALL ON TABLE "public"."conversation_members" FROM "authenticated";

REVOKE ALL ("last_delivered_at") ON TABLE "public"."conversation_members" FROM "authenticated";

GRANT UPDATE ("last_delivered_at") ON TABLE "public"."conversation_members" TO "authenticated";

REVOKE ALL ("last_read_at") ON TABLE "public"."conversation_members" FROM "authenticated";

GRANT UPDATE ("last_read_at") ON TABLE "public"."conversation_members" TO "authenticated";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "public"."conversation_members" TO "authenticated";

REVOKE ALL ON TABLE "public"."conversations" FROM "authenticated";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "public"."conversations" TO "authenticated";

REVOKE ALL ON TABLE "public"."friendships" FROM "authenticated";

GRANT SELECT ON TABLE "public"."friendships" TO "authenticated";

REVOKE ALL ON TABLE "public"."messages" FROM "authenticated";

REVOKE ALL ("content") ON TABLE "public"."messages" FROM "authenticated";

GRANT INSERT ("content") ON TABLE "public"."messages" TO "authenticated";

REVOKE ALL ("conversation_id") ON TABLE "public"."messages" FROM "authenticated";

GRANT INSERT ("conversation_id") ON TABLE "public"."messages" TO "authenticated";

REVOKE ALL ("id") ON TABLE "public"."messages" FROM "authenticated";

GRANT INSERT ("id") ON TABLE "public"."messages" TO "authenticated";

REVOKE ALL ("media_path") ON TABLE "public"."messages" FROM "authenticated";

GRANT INSERT ("media_path") ON TABLE "public"."messages" TO "authenticated";

REVOKE ALL ("type") ON TABLE "public"."messages" FROM "authenticated";

GRANT INSERT ("type") ON TABLE "public"."messages" TO "authenticated";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "public"."messages" TO "authenticated";

REVOKE ALL ON TABLE "public"."reports" FROM "authenticated";

REVOKE ALL ("details") ON TABLE "public"."reports" FROM "authenticated";

GRANT INSERT ("details") ON TABLE "public"."reports" TO "authenticated";

REVOKE ALL ("reason") ON TABLE "public"."reports" FROM "authenticated";

GRANT INSERT ("reason") ON TABLE "public"."reports" TO "authenticated";

REVOKE ALL ("reported_user_id") ON TABLE "public"."reports" FROM "authenticated";

GRANT INSERT ("reported_user_id") ON TABLE "public"."reports" TO "authenticated";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "public"."reports" TO "authenticated";

REVOKE ALL ON TABLE "public"."user_settings" FROM "authenticated";

REVOKE ALL ("push_notifications_enabled") ON TABLE "public"."user_settings" FROM "authenticated";

GRANT INSERT ("push_notifications_enabled"), UPDATE ("push_notifications_enabled") ON TABLE "public"."user_settings" TO "authenticated";

REVOKE ALL ("read_receipts_enabled") ON TABLE "public"."user_settings" FROM "authenticated";

GRANT INSERT ("read_receipts_enabled"), UPDATE ("read_receipts_enabled") ON TABLE "public"."user_settings" TO "authenticated";

REVOKE ALL ("show_last_seen") ON TABLE "public"."user_settings" FROM "authenticated";

GRANT INSERT ("show_last_seen"), UPDATE ("show_last_seen") ON TABLE "public"."user_settings" TO "authenticated";

REVOKE ALL ("show_online_status") ON TABLE "public"."user_settings" FROM "authenticated";

GRANT INSERT ("show_online_status"), UPDATE ("show_online_status") ON TABLE "public"."user_settings" TO "authenticated";

REVOKE ALL ("theme_preference") ON TABLE "public"."user_settings" FROM "authenticated";

GRANT INSERT ("theme_preference"), UPDATE ("theme_preference") ON TABLE "public"."user_settings" TO "authenticated";

REVOKE ALL ("typing_indicator_enabled") ON TABLE "public"."user_settings" FROM "authenticated";

GRANT INSERT ("typing_indicator_enabled"), UPDATE ("typing_indicator_enabled") ON TABLE "public"."user_settings" TO "authenticated";

REVOKE ALL ("user_id") ON TABLE "public"."user_settings" FROM "authenticated";

GRANT INSERT ("user_id") ON TABLE "public"."user_settings" TO "authenticated";

GRANT SELECT ON TABLE "public"."user_settings" TO "authenticated";
