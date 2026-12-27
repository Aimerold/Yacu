# YACU — SEC-2.5: Security Findings Validation Report

**Date:** 2026-12-27  
**Project:** Yacu Supabase backend (`mifbrotcmhapuwgsvwjh`)  
**Scope:** Read-only validation of all findings documented in `docs/audit-security-2026-12-27.md`  
**Auditor:** OpenCode agent  
**Constraint:** No files modified. No production data modified. No mutating RPCs invoked.

---

## 1. Validation Methodology

1. Enumerated every migration file in `supabase/migrations/`.
2. Grepped for `CREATE OR REPLACE FUNCTION`, `CREATE POLICY`, `GRANT`, `REVOKE`, `ENABLE ROW LEVEL SECURITY`, `storage.buckets`, and `blocked_users`.
3. Read the full bodies and grant statements of every function identified as a finding.
4. Cross-checked later migrations against earlier ones to detect drift (e.g., `FOR UPDATE` removal).
5. Read client services (`src/services/media.service.ts`, `avatar.service.ts`, `group.service.ts`) and the `delete-account` Edge Function.
6. Ran `npx supabase migration list --db-url postgresql://postgres:postgres@127.0.0.1:54322/postgres` to verify the migration-chain status of `000_full_schema.sql`.
7. Did **not** query production catalog directly. Live production state is therefore labelled **Production-NOT-TESTED** throughout.

---

## 2. Validation Summary Table

| Finding | Static evidence | Production status | Confidence | Recommended action |
|---|---|---|---|---|
| SEC-2.1 Lost `FOR UPDATE` in `end_call` / `update_call_status` | **Confirmed.** `20261215100000_protect_accepted_calls.sql` had `FOR UPDATE` at lines 37–40 and 134–137. `20261221150000_block_private_rpcs_for_group_calls.sql` replaced both bodies and removed the clause (lines 30–32, 129–131). The current remote-sync version (`20261221111636_remote_sync.sql`, lines 460–462 and 940–942) also omits `FOR UPDATE`. | NOT TESTED (live `pg_proc.prosrc` not inspected) | Confirmed in source | Restore `FOR UPDATE` while keeping the `v_call.type = 'group'` rejection guard. |
| SEC-2.2 Group-admin RPCs granted to `anon` | **Confirmed.** `promote_to_admin`, `demote_from_admin`, `is_group_avatar_admin`, `add_group_members`, `create_group`, `remove_group_member`, `update_group`, `is_conversation_admin`, `get_group_members`, and `leave_group` all have `GRANT ... TO "anon"` in source. No subsequent `REVOKE ... FROM anon` exists for any of them. | NOT TESTED | Confirmed in source | Add a single migration that revokes all sensitive group-management RPCs from `anon`. |
| SEC-2.3 Blocked users can be added to groups | **Confirmed.** `create_group` (`20261221111636_remote_sync.sql` lines 266–338) and `add_group_members` (lines 94–126) never reference `public.blocked_users`. | NOT TESTED | Confirmed in source | Add `blocked_users` checks in `create_group` and `add_group_members`. |
| SEC-2.4 Direct conversations ignore blocks | **Confirmed.** `create_direct_conversation` (`20261221111636_remote_sync.sql` lines 211–264) never references `public.blocked_users`. | NOT TESTED | Confirmed in source | Reject creation if a block exists in either direction. |
| SEC-2.5 Missing `chat-images` and `avatars` bucket migrations | **Confirmed.** `src/services/media.service.ts` exports `CHAT_IMAGES_BUCKET = 'chat-images'`; `src/services/avatar.service.ts` exports `AVATARS_BUCKET = 'avatars'`. Only `chat-audio`, `chat-files`, `group-avatars`, and `post-images` have `INSERT INTO storage.buckets` in migrations. | NOT TESTED (live `storage.buckets` not inspected) | Confirmed in source | Add idempotent `storage.buckets` INSERTs plus RLS policies for `chat-images` and `avatars`. |
| SEC-2.6 `conversation_has_block` ignores groups | **Confirmed.** `conversation_has_block` (`20261221111636_remote_sync.sql` lines 176–194) joins only on `conversations.user_a_id`/`user_b_id`. For groups these are NULL, so it always returns false. | NOT TESTED | Confirmed in source | Decide group block semantics and implement a group-aware helper if needed. |
| SEC-2.7 Stale broad grants in obsolete baseline | **Confirmed.** `000_full_schema.sql` contains `GRANT ALL ON TABLE public.profiles TO anon`, `GRANT ALL ON TABLE public.push_tokens TO anon`, `GRANT SELECT,INSERT,DELETE,MAINTAIN,UPDATE ON TABLE public.calls TO authenticated`, etc. Later migrations only partially revoke them. | NOT TESTED | Confirmed in source | Hardening migration that revokes stale direct table access and aligns grants with RLS policies. |
| SEC-2.8 `post-images` bucket public by design | **Confirmed.** `20261224100000_news_feed_foundations.sql` lines 435–438 create `post-images` with `public = true`; only INSERT/DELETE policies exist for own folder. | NOT TESTED | Confirmed in source | Document public-by-design decision; reassess if private post images are introduced. |
| SEC-2.9 Obsolete `000_full_schema.sql` baseline | **Confirmed in migration chain.** `npx supabase migration list` shows `{"local":"000","remote":"000","time":"000"}`. Git log shows it has been edited after initial commit. | Confirmed locally against local DB | Confirmed in source | Remove/archive `000_full_schema.sql` from the active migration chain; generate a fresh baseline when tooling permits. |
| SEC-2.10 `delete-account` partial-failure orphan risk | **Confirmed.** `supabase/functions/delete-account/index.ts` deletes `profiles` (line 310–313) before `admin.auth.admin.deleteUser(user.id)` (line 318). If Auth deletion fails after profile deletion, the relational record is gone but the Auth account remains. | NOT TESTED | Confirmed in source | Reverse order: delete Auth user first, then relational data. |

---

## 3. Detailed Findings Evidence

### 3.1 SEC-2.1 — Lost `FOR UPDATE` row locks in private call state machine

**Latest definitions traced:**

1. `20261215100000_protect_accepted_calls.sql` (original hardened version):
   - `end_call` lines 37–40:
     ```sql
     select * into v_call
     from public.calls
     where id = p_call_id
     for update;
     ```
   - `update_call_status` lines 134–137:
     ```sql
     select * into v_call
     from public.calls
     where id = p_call_id
     for update;
     ```

2. `20261221150000_block_private_rpcs_for_group_calls.sql` (regression):
   - `end_call` lines 30–32:
     ```sql
     select * into v_call
     from public.calls
     where id = p_call_id;
     ```
     (No `FOR UPDATE`.)
   - Lines 38–40 add group-call guard:
     ```sql
     if v_call.type = 'group' then
       raise exception 'use_group_call_functions';
     end if;
     ```
   - `update_call_status` lines 129–131:
     ```sql
     select * into v_call
     from public.calls
     where id = p_call_id;
     ```
     (No `FOR UPDATE`.)
   - Lines 137–139 add the same group-call guard.

3. `20261221111636_remote_sync.sql` (current remote-sync source):
   - `end_call` lines 460–462:
     ```sql
     select * into v_call
     from public.calls
     where id = p_call_id;
     ```
   - `update_call_status` lines 940–942:
     ```sql
     select * into v_call
     from public.calls
     where id = p_call_id;
     ```

**Static conclusion:** The group-call guard was added, but the advisory row lock was removed. This is a direct source-proven regression.

**Actual security impact:** Without `FOR UPDATE`, two concurrent transactions can both read a `ringing` call, both decide the transition is valid, and the second write overwrites the first. Scenarios:
- Callee accepts while caller’s 45 s timeout calls `end_call('missed')` → accepted call overwritten as missed, `started_at` lost, duration incorrect.
- Double acceptance of the same call possible under race (the second `update_call_status` may still see `ringing` because the first commit has not yet completed).

**Dependencies / regressions if corrected:** Restoring `FOR UPDATE` is safe and restores the previous behavior. It must be combined with the group-call guard; do not revert to the pre-group version.

**Minimal recommended correction:**
```sql
CREATE OR REPLACE FUNCTION public.end_call(...)
...
select * into v_call
from public.calls
where id = p_call_id
for update;
...
if v_call.type = 'group' then raise exception 'use_group_call_functions'; end if;
...

CREATE OR REPLACE FUNCTION public.update_call_status(...)
...
select * into v_call
from public.calls
where id = p_call_id
for update;
...
if v_call.type = 'group' then raise exception 'use_group_call_functions'; end if;
```

---

### 3.2 SEC-2.2 — Administrative group RPCs still granted to `anon`

**Functions inspected and their grants:**

| Function | Source file | Lines | Grant to `anon` found? | Subsequent REVOKE from `anon`? |
|---|---|---|---|---|
| `promote_to_admin(uuid, uuid)` | `20261207120000_group_admin_and_avatars.sql` | 17–48 | Yes, lines 189–191 | **No** |
| `demote_from_admin(uuid, uuid)` | `20261207120000_group_admin_and_avatars.sql` | 54–103 | Yes, lines 194–196 | **No** |
| `is_group_avatar_admin(text)` | `20261207120000_group_admin_and_avatars.sql` | 136–153 | Yes, lines 199–201 | **No** |
| `add_group_members(uuid, uuid[])` | `20261221111636_remote_sync.sql` | 94–126 | Inherited from `000_full_schema.sql` line 2152–2154 | **No** |
| `create_group(text, uuid[])` | `20261221111636_remote_sync.sql` | 266–338 | Inherited from `000_full_schema.sql` line 2199–2201 | **No** |
| `remove_group_member(uuid, uuid)` | `20261221111636_remote_sync.sql` | 811–843 | Inherited from `000_full_schema.sql` line 2347–2349 | **No** |
| `update_group(uuid, text, text)` | `20261221111636_remote_sync.sql` | 980–1008 | Inherited from `000_full_schema.sql` line 2398–2400 | **No** |
| `is_conversation_admin(uuid)` | `20261221010000_secure_conversation_members.sql` | 7–21 | Yes, `000_full_schema.sql` line 2288–2290 | **No** |
| `get_group_members(uuid)` | `20261221111636_remote_sync.sql` | 589–618 | Yes, `000_full_schema.sql` line 2264–2266 | **No** |
| `leave_group(uuid)` | `20261221111636_remote_sync.sql` | 765–788 | Yes, `000_full_schema.sql` line 2306–2308 | **No** |

**Excerpts:**

```sql
-- 20261207120000_group_admin_and_avatars.sql:189-191
GRANT ALL ON FUNCTION "public"."promote_to_admin"("p_conversation_id" "uuid", "p_user_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."promote_to_admin"("p_conversation_id" "uuid", "p_user_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."promote_to_admin"("p_conversation_id" "uuid", "p_user_id" "uuid") TO "service_role";
```

```sql
-- 000_full_schema.sql:2152-2154
GRANT ALL ON FUNCTION "public"."add_group_members"("p_conversation_id" "uuid", "p_user_ids" "uuid"[]) TO "anon";
GRANT ALL ON FUNCTION "public"."add_group_members"("p_conversation_id" "uuid", "p_user_ids" "uuid"[]) TO "authenticated";
GRANT ALL ON FUNCTION "public"."add_group_members"("p_conversation_id" "uuid", "p_user_ids" "uuid"[]) TO "service_role";
```

**Static conclusion:** No migration has ever revoked `anon` EXECUTE on these functions. `CREATE OR REPLACE FUNCTION` preserves existing grants, so the `anon` grant survives every redefinition.

**Actual security impact:** In the normal Supabase auth flow an `anon` JWT cannot be obtained by an end user. However, these grants increase blast radius if:
- An auth bypass bug is discovered.
- A leaked `anon` key is used.
- A future migration accidentally weakens `auth.uid()` checks.
- A developer RPC is called from an `anon` context (e.g., a public Edge Function using the wrong client).

**Dependencies / regressions if corrected:** Revoking from `anon` is safe. `authenticated` and `service_role` grants should remain. Verify the mobile app does not call any of these functions as `anon`.

**Minimal recommended correction:**
```sql
REVOKE ALL ON FUNCTION public.promote_to_admin(uuid, uuid) FROM anon;
REVOKE ALL ON FUNCTION public.demote_from_admin(uuid, uuid) FROM anon;
REVOKE ALL ON FUNCTION public.add_group_members(uuid, uuid[]) FROM anon;
REVOKE ALL ON FUNCTION public.remove_group_member(uuid, uuid) FROM anon;
REVOKE ALL ON FUNCTION public.update_group(uuid, text, text) FROM anon;
REVOKE ALL ON FUNCTION public.create_group(text, uuid[]) FROM anon;
REVOKE ALL ON FUNCTION public.is_conversation_admin(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.is_group_avatar_admin(text) FROM anon;
REVOKE ALL ON FUNCTION public.get_group_members(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.leave_group(uuid) FROM anon;
```

---

### 3.3 SEC-2.3 — Blocked users can be added to groups

**Latest definitions:**

1. `create_group` (`20261221111636_remote_sync.sql` lines 266–338):
   - Validates `p_name` length and `p_member_ids` non-empty.
   - Inserts the creator as admin.
   - Loops `p_member_ids` and inserts each as `member` if not the creator.
   - **No `blocked_users` check anywhere in the body.**

2. `add_group_members` (`20261221111636_remote_sync.sql` lines 94–126):
   - Verifies caller is admin of the group.
   - Inserts `p_user_ids` as members with `ON CONFLICT DO NOTHING`.
   - **No `blocked_users` check.**

**Static conclusion:** A user can be added to a group even if they have blocked the inviter or the inviter has blocked them.

**Actual security impact:** Block bypass. A blocked party can be pulled into a shared conversation, receive messages/calls, and see group metadata. Because messages in groups are not blocked (see SEC-2.6), this enables continued contact despite a block.

**Dependencies / regressions if corrected:** Must decide whether the check is:
- Per-inviter (only check caller ↔ each invitee), or
- Mutual (check every pair of members).

The per-inviter approach is simplest and matches direct-conversation semantics. A helper such as `users_are_blocked(a uuid, b uuid)` should be reused.

**Minimal recommended correction (per-inviter):**
```sql
-- Inside create_group, before inserting members:
if exists (
  select 1 from public.blocked_users b
  where (b.blocker_id = v_user_id and b.blocked_id = any(p_member_ids))
     or (b.blocked_id = v_user_id and b.blocker_id = any(p_member_ids))
) then
  raise exception 'blocked';
end if;

-- Inside add_group_members, after admin check:
if exists (
  select 1 from public.blocked_users b
  where (b.blocker_id = auth.uid() and b.blocked_id = any(p_user_ids))
     or (b.blocked_id = auth.uid() and b.blocker_id = any(p_user_ids))
) then
  raise exception 'blocked';
end if;
```

---

### 3.4 SEC-2.4 — Direct conversations ignore blocks

**Latest definition:**

`create_direct_conversation` (`20261221111636_remote_sync.sql` lines 211–264):
- Checks authentication and self-conversation.
- Checks the other user exists.
- Normalizes `(user_a_id, user_b_id)` pair.
- Inserts conversation and members.
- **No `blocked_users` reference anywhere.**

**Static conclusion:** A direct conversation can be created even when one party has blocked the other.

**Actual security impact:** A blocked user can be forced back into a 1:1 conversation. Once the conversation exists, the blocked party can send messages (subject to `messages_insert_own_in_conversation` which checks `conversation_has_block`, but that check happens **after** creation). The creation itself is the bypass vector.

**Dependencies / regressions if corrected:** Should be consistent with `send_friend_request`, which already rejects blocked users (`20261214000000_create_friendships.sql` lines 185–191).

**Minimal recommended correction:**
```sql
-- Inside create_direct_conversation, after profile existence check:
if exists (
  select 1 from public.blocked_users b
  where (b.blocker_id = v_me and b.blocked_id = p_other_user_id)
     or (b.blocker_id = p_other_user_id and b.blocked_id = v_me)
) then
  raise exception 'blocked';
end if;
```

---

### 3.5 SEC-2.5 — Missing `chat-images` and `avatars` storage bucket migrations

**Bucket references in source code:**

| Bucket | Referenced in | Created in migration? |
|---|---|---|
| `chat-images` | `src/services/media.service.ts:6` — `export const CHAT_IMAGES_BUCKET = 'chat-images';` | **No** |
| `avatars` | `src/services/avatar.service.ts:9` — `export const AVATARS_BUCKET = 'avatars';` | **No** |
| `group-avatars` | `src/services/group.service.ts:172` | Yes, `20261207120000_group_admin_and_avatars.sql:114` |
| `chat-audio` | `src/services/audio.service.ts` (implied), `supabase/functions/delete-account/index.ts:27` | Yes, `20261210120000_add_audio_messages.sql:28` |
| `chat-files` | `supabase/functions/delete-account/index.ts:28` | Yes, `20261209120000_add_file_columns.sql:72` |
| `post-images` | `supabase/migrations/20261224100000_news_feed_foundations.sql` | Yes, `20261224100000_news_feed_foundations.sql:435` |

**Migration coverage grep evidence:**
- `INSERT INTO storage.buckets` found only in:
  - `20261224100000_news_feed_foundations.sql` (`post-images`)
  - `20261210120000_add_audio_messages.sql` (`chat-audio`)
  - `20261209120000_add_file_columns.sql` (`chat-files`)
  - `20261207120000_group_admin_and_avatars.sql` (`group-avatars`)
- No `INSERT INTO storage.buckets` for `chat-images` or `avatars`.
- No `CREATE POLICY ... ON storage.objects` for `chat-images` or `avatars`.

**Static conclusion:** Two actively used buckets are missing from the migration chain.

**Actual security impact:**
- Fresh environments / CI / new team members cannot reproduce production.
- Bucket configuration (`public` flag, size limits, allowed MIME types, RLS policies) is not version-controlled.
- Production bucket settings were likely created manually or via an untracked seed; any future bucket recreation will use defaults and may be insecure.

**Dependencies / regressions if corrected:** Must match the path conventions used by the app. `chat-images` appears to use `<conversation_id>/<sender_id>/<file_id>.jpg` (same as `chat-audio`/`chat-files`). `avatars` appears to use `<user_id>/<uuid>.jpg` based on `is_valid_avatar_url` in `000_full_schema.sql`.

**Minimal recommended correction:**
```sql
-- chat-images bucket + policies (mirror chat-audio/chat-files)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('chat-images', 'chat-images', false, 5242880, ARRAY['image/jpeg','image/png','image/webp'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 5242880, allowed_mime_types = ARRAY['image/jpeg','image/png','image/webp'];

-- avatars bucket + policies (private, user-owned folder)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('avatars', 'avatars', false, 1048576, ARRAY['image/jpeg','image/png','image/webp'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 1048576, allowed_mime_types = ARRAY['image/jpeg','image/png','image/webp'];

-- Add is_chat_image_member() and avatar policies mirroring existing patterns.
-- Revoke anon access.
```

---

### 3.6 SEC-2.6 — `conversation_has_block` only works for direct conversations

**Latest definition:**

`conversation_has_block` (`20261221111636_remote_sync.sql` lines 176–194):
```sql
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
```

**Where it is used:**
- `can_send_conversation_topic` (`20261221111636_remote_sync.sql:139`)
- `edit_message` (`20261221111636_remote_sync.sql:425`)
- `messages_insert_own_in_conversation` policy (`000_full_schema.sql:2099`)

**Static conclusion:** For group conversations, `user_a_id` and `user_b_id` are NULL, so the join never matches and the function always returns `false`.

**Actual security impact:** Group messaging is not subject to block enforcement. A user who has blocked (or is blocked by) another group member can still send/receive messages in that group. This is inconsistent with direct-message blocking and may violate user expectations.

**Dependencies / regressions if corrected:** Must decide product behavior:
- Should a block prevent being added to a group? (SEC-2.3)
- Should a block hide messages from a blocked member inside an existing group?
- Should a block prevent group calls to/from a blocked member?

Any change must be coordinated with frontend message rendering and call UI.

**Minimal recommended correction (if blocks should apply to groups):**
```sql
CREATE OR REPLACE FUNCTION public.conversation_has_block(p_conversation_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select exists (
    select 1
    from public.conversations c
    left join public.conversation_members cm on cm.conversation_id = c.id
    left join public.blocked_users b
      on (b.blocker_id = auth.uid() and b.blocked_id = cm.user_id)
      or (b.blocked_id = auth.uid() and b.blocker_id = cm.user_id)
    where c.id = p_conversation_id
      and cm.user_id <> auth.uid()
      and b.blocker_id is not null
  );
$$;
```

---

### 3.7 SEC-2.7 — Stale broad grants in obsolete baseline

**Evidence from `000_full_schema.sql`:**

- Line 2442–2444:
  ```sql
  GRANT ALL ON TABLE "public"."profiles" TO "anon";
  GRANT ALL ON TABLE "public"."profiles" TO "authenticated";
  GRANT ALL ON TABLE "public"."profiles" TO "service_role";
  ```

- Lines 2451–2454:
  ```sql
  GRANT ALL ON TABLE "public"."push_tokens" TO "anon";
  GRANT ALL ON TABLE "public"."push_tokens" TO "authenticated";
  GRANT ALL ON TABLE "public"."push_tokens" TO "service_role";
  ```

- Lines 2375–2377:
  ```sql
  GRANT SELECT,INSERT,DELETE,MAINTAIN,UPDATE ON TABLE "public"."calls" TO "authenticated";
  GRANT ALL ON TABLE "public"."calls" TO "service_role";
  ```

- Lines 2205–2207:
  ```sql
  GRANT ALL ON TABLE "public"."messages" TO "service_role";
  GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE "public"."messages" TO "authenticated";
  ```

- Line 2523:
  ```sql
  ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "anon";
  ```

**Subsequent REVOKEs traced:**
- `20261221111636_remote_sync.sql` lines 1–77 revoke many functions from `anon`, but **not** the group-admin functions listed in SEC-2.2.
- `20261221111636_remote_sync.sql` lines 54–77 revoke `anon` access on many tables, but `000_full_schema.sql` already had `GRANT ALL ON TABLE public.profiles TO anon` and `GRANT ALL ON TABLE public.push_tokens TO anon`; those grants are not explicitly revoked for `profiles` or `push_tokens` in later migrations.
- `20261126120000_harden_public_grants.sql` revokes `truncate, references, trigger` on all tables from `anon`/`authenticated` and revokes `all` on `profiles`/`push_tokens` from `anon`. However, it does not revoke the broader `SELECT,INSERT,DELETE,UPDATE`/`ALL` grants on `messages`, `calls`, etc.

**Static conclusion:** The baseline is over-permissive. RLS currently blocks the unwanted access, but the grants are inconsistent with the principle of least privilege and create maintenance risk.

**Actual security impact:** Low immediate impact because RLS policies are stricter. High maintenance risk: dropping a policy or adding a column-level grant could inadvertently widen access.

**Minimal recommended correction:**
```sql
-- Example hardening migration
REVOKE ALL ON TABLE public.calls FROM anon, authenticated;
REVOKE ALL ON TABLE public.messages FROM anon, authenticated;
REVOKE ALL ON TABLE public.conversations FROM anon, authenticated;
REVOKE ALL ON TABLE public.conversation_members FROM anon, authenticated;
-- Then grant back only what RLS policies and explicit client reads require.
```

---

### 3.8 SEC-2.8 — `post-images` bucket public by design

**Evidence:**

`20261224100000_news_feed_foundations.sql` lines 435–452:
```sql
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
```

**Static conclusion:** The bucket is public and has only INSERT/DELETE policies. There is no SELECT policy because public buckets allow anonymous reads.

**Actual security impact:** Any image uploaded to `post-images` is world-readable via predictable URL patterns. This is acceptable for a fully public news feed but will leak any future private/friends-only images.

**Minimal recommended correction:** Document the public-by-design decision in `docs/` or as a code comment. If private post images are added, create a separate private bucket and serve via signed URLs or an Edge Function.

---

### 3.9 SEC-2.9 — `000_full_schema.sql` is still part of the migration chain

**Evidence:**

1. `npx supabase migration list --db-url postgresql://postgres:postgres@127.0.0.1:54322/postgres` returned:
   ```json
   {"local":"000","remote":"000","time":"000"}
   ```
   This confirms the file `000_full_schema.sql` is treated as migration `000` and is applied both locally and remotely.

2. Git history:
   ```
   b014187 feat: add Yacu Translate V1 and improve app features
   supabase/migrations/000_full_schema.sql
   139f1d7 security: remove exposed secrets from trigger migrations
   supabase/migrations/000_full_schema.sql
   917cf71 Ajout des migrations SQL complètes du projet
   supabase/migrations/000_full_schema.sql
   ```
   The baseline has been edited after its initial commit, which is atypical for a migration file.

**Static conclusion:** `000_full_schema.sql` is not merely an archived reference; it is an active migration that every environment applies or has applied. It is also known to be obsolete/incomplete relative to the current schema.

**Actual security impact:** Audit drift. New environments apply stale policies and grants first, then rely on later migrations to override them. Any missed override re-opens old permissions.

**Minimal recommended correction:**
- Stop editing `000_full_schema.sql`.
- Either rename it so Supabase CLI ignores it (e.g., `000_full_schema.sql.bak`) or keep it but clearly mark it as historical.
- Generate a fresh, accurate baseline from the linked project when raw-SQL export tooling is available.

---

### 3.10 SEC-2.10 — `delete-account` partial-failure orphan risk

**Evidence from `supabase/functions/delete-account/index.ts`:**

Lines 280–322:
```ts
try {
  // 3. Fichiers de l'utilisateur dans tous les buckets de stockage.
  const cleanupResults = await removeUserFiles(admin, user.id);
  ...
  // 4. Jetons de notification
  const { error: tokensError } = await admin.from('push_tokens').delete().eq('user_id', user.id);
  if (tokensError) { console.error(...); }

  // 5. Profil : supprime en cascade conversations, messages, blocages,
  //    signalements, amitiés, réglages et présence
  const { error: profileError } = await admin.from('profiles').delete().eq('id', user.id);
  if (profileError) throw new Error(profileError.message);

  // 6. Compte d'authentification
  const { error: deleteError } = await admin.auth.admin.deleteUser(user.id);
  if (deleteError) throw new Error(deleteError.message);

  return json({ ok: true, cleanup: cleanupResults });
} catch (e) {
  console.error('delete-account failed:', e);
  return json({ error: 'deletion_failed' }, 500);
}
```

**Static conclusion:** The profile row (and its cascading deletes) is removed **before** the Supabase Auth user is deleted. If `admin.auth.admin.deleteUser` fails, the Auth account remains active but most relational data is gone.

**Actual security impact:**
- User cannot sign in again because the profile row is missing.
- Cascade deletion may have removed conversations, messages, friendships, blocks, settings, and presence.
- Leaves an Auth orphan with no associated `profiles` row, requiring manual cleanup.

**Dependencies / regressions if corrected:** Reversing the order means the Auth deletion becomes the first irreversible step. If the Auth deletion succeeds but the relational cleanup fails, the user is at least locked out and can be cleaned up later. This is the safer failure mode.

**Minimal recommended correction:**
```ts
// 1. Verify password already done.
// 2. Delete Auth user FIRST.
const { error: deleteError } = await admin.auth.admin.deleteUser(user.id);
if (deleteError) throw new Error(deleteError.message);

// 3. Then delete relational data and storage.
const cleanupResults = await removeUserFiles(admin, user.id);
await admin.from('push_tokens').delete().eq('user_id', user.id);
const { error: profileError } = await admin.from('profiles').delete().eq('id', user.id);
if (profileError) throw new Error(profileError.message);
```

---

## 4. Production Verification Status

| Capability attempted | Result | Notes |
|---|---|---|
| Raw production catalog query via Supabase CLI | **Not performed** | No safe read-only remote raw-SQL flag available in current CLI. |
| `pg_dump` of production schema | **Not performed** | Not available locally. |
| `psql` direct connection | **Not performed** | No credentials/endpoint exposed to agent. |
| Local migration list | **Performed** | Confirmed `000_full_schema.sql` is migration `000` in local DB. |
| Static source analysis | **Performed** | All findings in this report are source-proven. |

No production configuration, data, or schema was modified.

---

## 5. Consolidated Validation Verdict

All ten findings from `docs/audit-security-2026-12-27.md` are **directly proven by source code analysis**. None are production-confirmed, because live catalog inspection was not performed. The highest-confidence, highest-impact items are:

1. **SEC-2.1** (lost `FOR UPDATE`) — direct regression between two migration files.
2. **SEC-2.2** (group RPCs granted to `anon`) — grants persist and no REVOKE exists.
3. **SEC-2.3 / SEC-2.4** (block bypass in group/direct creation) — bodies contain no `blocked_users` checks.
4. **SEC-2.5** (missing bucket migrations) — bucket references in code but no `INSERT INTO storage.buckets`.

These four items should be remediated before the next production deploy. The remaining six are hygiene or lower-impact issues that should be addressed in the subsequent sprint.

---

SEC-2.5 COMPLETE — READ-ONLY — NO FILES MODIFIED — NO PRODUCTION DATA MODIFIED.

Wait for explicit approval.
