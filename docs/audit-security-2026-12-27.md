# Yacu Supabase Security Audit Report (SEC-2)

**Date:** 2026-12-27  
**Scope:** Supabase database, Edge Functions, and frontend service code — read-only static analysis.  
**Project ref:** `mifbrotcmhapuwgsvwjh` (eu-west-2, ACTIVE_HEALTHY).  
**Auditor:** OpenCode agent.  
**Classification:** Internal — contains security findings; no secrets or API keys are disclosed.

---

## 1. Executive Summary

This audit is a **read-only static analysis** of the Yacu Supabase backend (migrations under `supabase/migrations/`, Edge Functions under `supabase/functions/`, and frontend services under `src/services/`). No production queries, exploits, or schema modifications were performed. Production catalog state is inferred from the migration chain and clearly labelled as **NOT TESTED** where applicable.

The codebase has a strong security-oriented design pattern: most writes are centralized behind `SECURITY DEFINER` RPCs, core tables have RLS enabled, and direct table grants to `anon` are largely revoked in later migrations. However, **several regressions and gaps were identified**, including lost row-locking in the call state machine, administrative RPCs still granted to `anon`, missing block checks in conversation creation, and missing storage-bucket migrations.

### Top findings at a glance

| ID | Finding | Severity |
|---|---|---|
| SEC-2.1 | `end_call` / `update_call_status` lost `FOR UPDATE` row locks — call-state race condition regressed | **P0 — High** |
| SEC-2.2 | `promote_to_admin` / `demote_from_admin` still granted to `anon` | **P0 — High** |
| SEC-2.3 | `create_group` / `add_group_members` do not check `blocked_users` | **P0 — High** |
| SEC-2.4 | `create_direct_conversation` does not check `blocked_users` | **P0 — High** |
| SEC-2.5 | `chat-images` and `avatars` buckets are referenced in code but never created in migrations | **P0 — High** |
| SEC-2.6 | `conversation_has_block` only covers direct conversations; group block semantics undefined | **P1 — Medium** |
| SEC-2.7 | Broad/legacy table grants to `anon` remain in `000_full_schema.sql`; RLS blocks them but hygiene is poor | **P1 — Medium** |
| SEC-2.8 | `post-images` bucket is public by design; data leakage risk if non-public images are ever stored | **P1 — Medium** |
| SEC-2.9 | `000_full_schema.sql` is obsolete; production state cannot be reliably reconstructed from it | **P1 — Medium** |
| SEC-2.10 | `delete-account` Edge Function deletes the profile before deleting the Auth user — orphan risk on partial failure | **P2 — Low** |

All findings are detailed below with file references, impact analysis, and remediation recommendations. **No remediation has been applied**; explicit approval is required before any change.

---

## 2. Scope & Methodology

### In scope
- **Tables:** `profiles`, `conversations`, `conversation_members`, `messages`, `message_receipts`/`conversation_members.last_read_at`, `calls`, `call_participants`, `user_settings`, `push_tokens`, `friendships`, `blocked_users`, `user_presence`, `push_deliveries`, `posts`, `post_comments`, `post_reactions`, `post_reports`, `comment_reports`, `message_translations`, `user_conversation_translation_settings`, `storage.objects`.
- **Code:** all `.sql` migrations in `supabase/migrations/`, all Edge Functions in `supabase/functions/`, frontend services in `src/services/call.service.ts`, `src/services/message.service.ts`, `src/lib/supabase.ts`.
- **Security dimensions:** RLS policies, table/function privileges, `SECURITY DEFINER` functions, row-level locking, trigger behavior, storage bucket policies, migration drift, and client-side assumptions.

### Out of scope / NOT TESTED
- Direct production catalog inspection via raw SQL (`pg_dump`, `psql`, or `supabase sql --db` remote execution) was not safely available, so the live state of functions, policies, grants, and triggers is **NOT TESTED**.
- Live exploit testing, fuzzing, or penetration testing against production.
- Supabase Auth MFA, SAML, or external provider configurations.
- iOS/Android native code or third-party SDK hardening outside the repository.

### Methodology
1. Enumerated the full migration chain (`supabase/migrations/*.sql`).
2. Tracked every `CREATE OR REPLACE FUNCTION`, `CREATE POLICY`, `GRANT`, `REVOKE`, `ENABLE ROW LEVEL SECURITY`, and storage-related statement.
3. Compared later migrations against earlier ones to detect security-weakening drift.
4. Inspected Edge Functions for authorization, secret handling, and privilege separation.
5. Reviewed frontend service code for client-side assumptions that could be bypassed.
6. Cross-checked prior audit hypotheses (call_log forgery, lost locks, `mark_all_delivered`, admin RPCs, group block bypass, storage gaps, `start_call` auth).

---

## 3. Detailed Findings

### 3.1 RLS & table access matrix (static analysis)

| Table | RLS enabled | Direct `authenticated` grants | Effective policies (latest migration) | Assessment |
|---|---|---|---|---|
| `profiles` | Yes | `ALL` (legacy from `000_full_schema`) | `SELECT USING true`, `UPDATE own` | ⚠️ `GRANT ALL TO anon` is stale but RLS prevents anon access because no anon policy exists. |
| `conversations` | Yes | `SELECT,INSERT,DELETE,UPDATE` | `SELECT member`, `INSERT creator`, `UPDATE group admin` | ✅ Direct writes mostly blocked; groups created via RPC. |
| `conversation_members` | Yes | `SELECT,INSERT,DELETE,UPDATE` | `SELECT member`, `DELETE own/admin`, `INSERT admin`, legacy `Creators can add themselves` dropped | ⚠️ `INSERT` policy historically allowed creator self-add; removed in `20261221010000_secure_conversation_members.sql`. Current state **NOT TESTED**. |
| `messages` | Yes | `SELECT,INSERT,DELETE,UPDATE` | `SELECT member`, `INSERT own+member+not blocked+image path` | ✅ No UPDATE/DELETE policies → direct edits fail; RPCs used. `DELETE`/`UPDATE` grants are dead code. |
| `calls` | Yes | `SELECT,INSERT,DELETE,MAINTAIN,UPDATE` (legacy) | `SELECT member`, (INSERT/UPDATE/DELETE policies dropped in `20261221020000_lock_calls_writes.sql`) | ⚠️ Direct writes should now fail; verify production has no residual policies. State **NOT TESTED**. |
| `call_participants` | Yes | `SELECT` only | `SELECT` via membership/participation (`20261218202000_backend_group_call_foundations.sql`) | ✅ Correctly restricted. |
| `friendships` | Yes | `SELECT` only | `SELECT participant` | ✅ Correct. |
| `blocked_users` | Yes | `SELECT,INSERT,DELETE,UPDATE` | `SELECT/INSERT/DELETE own blocker` | ✅ Correct. |
| `user_settings` | Yes | column-level INSERT/UPDATE/SELECT own | own-only policies | ✅ Correct. |
| `push_tokens` | Yes | `ALL` (legacy) | own-only policy | ⚠️ Stale `ALL TO anon` but blocked by RLS. |
| `user_presence` | Yes | `ALL TO service_role`; revoked from `anon`/`authenticated` | **No policies** | ✅ Access only via `touch_presence()` (SECURITY DEFINER). |
| `push_deliveries` | Yes | `ALL TO service_role`; revoked from `anon`/`authenticated` | **No policies** | ✅ Internal service table. |
| `posts`, `post_reactions`, `post_comments`, `post_reports` | Yes | Revoked from `anon`/`authenticated` | **No policies** | ✅ Access only via SECURITY DEFINER RPCs. |
| `message_translations` | Yes | `SELECT` to authenticated | `SELECT` via conversation membership | ✅ Correct. |
| `comment_reports` | Yes | Revoked from `anon`/`authenticated` | **No policies** | ✅ Access only via `report_comment()` RPC. |

**Observation:** The project relies heavily on "RLS enabled + no policies + no direct grants" for tables that should only be accessed through RPCs. This is a valid defense-in-depth pattern, but it requires that every new table correctly revokes direct access. The legacy grants in `000_full_schema.sql` are over-broad and should be cleaned up.

### 3.2 Lost row locks in private call state machine (SEC-2.1) — P0

**Files:**
- `supabase/migrations/20261215100000_protect_accepted_calls.sql` (correct version)
- `supabase/migrations/20261221150000_block_private_rpcs_for_group_calls.sql` (regression)
- `supabase/migrations/20261221111636_remote_sync.sql` (current remote-sync version)

**Description:**
The `20261215100000_protect_accepted_calls.sql` migration explicitly added `FOR UPDATE` to both `end_call()` and `update_call_status()` to prevent race conditions between caller timeout and callee acceptance:

```sql
select * into v_call from public.calls where id = p_call_id for update;
```

The later migration `20261221150000_block_private_rpcs_for_group_calls.sql` redefined both functions to reject group calls (`use_group_call_functions`) but **removed the `FOR UPDATE` clause**:

```sql
select * into v_call from public.calls where id = p_call_id;
```

The same un-locked version appears in `20261221111636_remote_sync.sql`, which is the latest remote sync.

**Impact:**
Two concurrent transactions can read the same `calls` row in `ringing` state, both decide the transition is valid, and the second write overwrites the first. This re-opens the original bug: an accepted call can be overwritten as `missed`, `declined`, or `busy`, corrupting call duration, call logs, and LiveKit session state. It also allows double-acceptance anomalies in `update_call_status()`.

**Evidence:**
- `20261215100000_protect_accepted_calls.sql` lines 14–41 and 114–138 contain `FOR UPDATE`.
- `20261221150000_block_private_rpcs_for_group_calls.sql` lines 30–32 and 129–131 omit `FOR UPDATE`.
- `20261221111636_remote_sync.sql` lines 460–462 and 940–942 omit `FOR UPDATE`.

**Recommendation:**
Restore `FOR UPDATE` in both `public.end_call(uuid, text, text)` and `public.update_call_status(uuid, text)` while keeping the group-call rejection guard. Add a regression test that verifies the lock clause in `pg_proc.prosrc` or a concurrent-acceptance SQL test.

**Status:** Production state **NOT TESTED**; the live function source may differ if ad-hoc fixes were applied outside migrations.

### 3.3 Administrative group RPCs still granted to `anon` (SEC-2.2) — P0

**Files:**
- `supabase/migrations/20261207120000_group_admin_and_avatars.sql` lines 189–196, 199–201
- `supabase/migrations/000_full_schema.sql` lines 2152–2154, 2347–2349, 2398–2400
- `supabase/migrations/20261221111636_remote_sync.sql` (does **not** revoke these)

**Description:**
The following functions are granted to `anon`:
- `public.promote_to_admin(uuid, uuid)`
- `public.demote_from_admin(uuid, uuid)`
- `public.add_group_members(uuid, uuid[])`
- `public.remove_group_member(uuid, uuid)`
- `public.update_group(uuid, text, text)`
- `public.is_conversation_admin(uuid)`
- `public.is_group_avatar_admin(text)`
- `public.get_group_members(uuid)`
- `public.leave_group(uuid)`

`anon` cannot authenticate in the usual auth flow, but if any of these functions ever fail to check `auth.uid()` or if an authentication bug allows an `anon` JWT to be obtained, these functions become directly exploitable. Several of them do not check group membership for the *target* user in all paths (e.g., `promote_to_admin` only verifies the caller is admin; it does not verify the target is a member, although the subsequent UPDATE would affect 0 rows if not).

**Impact:**
Privilege-escalation and group-manipulation surface exposed to the unauthenticated role. Defense in depth requires that sensitive RPCs be revoked from `anon`.

**Recommendation:**
Add a migration that revokes all sensitive group-management functions from `anon`:

```sql
REVOKE ALL ON FUNCTION public.promote_to_admin(uuid, uuid) FROM anon;
REVOKE ALL ON FUNCTION public.demote_from_admin(uuid, uuid) FROM anon;
REVOKE ALL ON FUNCTION public.add_group_members(uuid, uuid[]) FROM anon;
REVOKE ALL ON FUNCTION public.remove_group_member(uuid, uuid) FROM anon;
REVOKE ALL ON FUNCTION public.update_group(uuid, text, text) FROM anon;
-- Also audit is_conversation_admin, is_group_avatar_admin, get_group_members, leave_group
```

### 3.4 Blocked users can be added to groups / direct chats (SEC-2.3 / SEC-2.4) — P0

**Files:**
- `supabase/migrations/20261221111636_remote_sync.sql` lines 211–338 (`create_direct_conversation`, `create_group`, `add_group_members`)

**Description:**
- `create_direct_conversation(p_other_user_id uuid)` creates a 1:1 conversation without checking whether the caller or the other user has an active `blocked_users` row.
- `create_group(p_name, p_member_ids)` and `add_group_members(p_conversation_id, p_user_ids)` add arbitrary user IDs to a group without checking `blocked_users`.

The existing `conversation_has_block(p_conversation_id)` helper only works for direct conversations and requires the caller to be one of `user_a_id`/`user_b_id`; it is not used during creation.

**Impact:**
A blocked user can be force-added to a group by any member (or even re-create a direct conversation), bypassing the block and enabling harassment. Because `messages` insertion checks `conversation_has_block()` for existing conversations, the creation-time gap is the bypass vector.

**Recommendation:**
1. In `create_direct_conversation`, reject if a block exists in either direction.
2. In `create_group` and `add_group_members`, reject the entire request (or filter the list) if any proposed member has blocked the caller or vice versa. Document whether group blocks should be mutual or per-inviter.
3. Consider a helper `users_are_blocked(a, b)` and reuse it consistently.

### 3.5 Missing storage bucket migrations (SEC-2.5) — P0

**Files referenced:**
- `src/services/media.service.ts` (`chat-images`)
- `src/services/avatar.service.ts` (`avatars`)
- `src/services/group.service.ts` (`group-avatars`)
- `supabase/functions/delete-account/index.ts` references `chat-images`, `chat-audio`, `chat-files`, `avatars`, `group-avatars`

**Migration coverage found:**
- `chat-audio` ✅ created in `20261210120000_add_audio_messages.sql`
- `chat-files` ✅ created in `20261209120000_add_file_columns.sql`
- `group-avatars` ✅ created in `20261207120000_group_admin_and_avatars.sql`
- `post-images` ✅ created in `supabase/migrations/20261224100000_news_feed_foundations.sql`
- **`chat-images`** ❌ not created in any migration
- **`avatars`** ❌ not created in any migration

**Impact:**
If the database is ever reset or cloned from migrations, uploads to `chat-images` and `avatars` will fail with a bucket-not-found error. In production, these buckets likely exist from manual creation or an earlier untracked seed, which means:
- bucket settings (`public`/`private`, size limits, MIME types, CORS) are not under version control,
- there may be no RLS policies backing them in code,
- a fresh environment cannot reproduce production behavior.

**Recommendation:**
Add idempotent bucket-creation migrations for `chat-images` and `avatars`, matching the project's security model:
- `avatars` should be private or at least restricted to the owning user.
- `chat-images` should follow the same pattern as `chat-audio`/`chat-files` (members of the conversation can read; sender can delete; path format `<conversation_id>/<sender_id>/<file_id>.<ext>`).
- Add matching `CREATE POLICY` statements on `storage.objects` and revoke direct access from `anon`.

### 3.6 `conversation_has_block` only works for direct conversations (SEC-2.6) — P1

**Files:**
- `supabase/migrations/000_full_schema.sql` lines 164–177
- `supabase/migrations/20261221111636_remote_sync.sql` lines 176–193

**Description:**
`conversation_has_block` joins `conversations.user_a_id`/`user_b_id` with `blocked_users`. For group conversations, `user_a_id` and `user_b_id` are `NULL`, so the function always returns `false`.

The `messages_insert_own_in_conversation` policy uses this function, meaning **group messages are not blocked even if the sender has blocked a recipient or vice versa**. This may be intentional for group semantics, but it is not documented and contradicts user expectations.

**Recommendation:**
Decide and document the product rule for blocks in groups. If groups should respect blocks, implement a group-aware block check that verifies whether the sender has blocked *any* group member or vice versa, and enforce it in the messages policy and in group call RPCs.

### 3.7 Stale/over-broad grants in `000_full_schema.sql` (SEC-2.7) — P1

**File:** `supabase/migrations/000_full_schema.sql`

**Description:**
The baseline schema contains grants that are later partially revoked, but never fully cleaned up:
- `GRANT ALL ON TABLE public.profiles TO anon;`
- `GRANT ALL ON TABLE public.push_tokens TO anon;`
- `GRANT SELECT,INSERT,DELETE,MAINTAIN,UPDATE ON TABLE public.calls TO authenticated;`
- `GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE public.messages TO authenticated;`

Because RLS is enabled and the effective policies are stricter, the direct grants do not currently grant access beyond what policies allow. However, they create a **maintenance risk**: a future migration that drops a policy or a new column-level grant could inadvertently widen access.

**Recommendation:**
Introduce a hardening migration that:
1. Revokes all direct table access from `anon` and `authenticated` on tables that are only written via RPCs (`calls`, `messages`, `conversations`, `conversation_members`, etc.).
2. Grants back only the minimum column-level privileges required by RLS policies or explicit client reads.
3. Removes `000_full_schema.sql` from the active migration chain (it is already marked obsolete) and ensures `supabase migration list` does not treat it as authoritative.

### 3.8 `post-images` bucket is public (SEC-2.8) — P1

**File:** `supabase/migrations/20261224100000_news_feed_foundations.sql` lines 435–452

**Description:**
The `post-images` bucket is created with `public = true`, and only INSERT/DELETE policies exist (own folder). No SELECT policy is needed because public buckets allow anonymous reads.

**Impact:**
Any image uploaded to `post-images` is world-readable by URL enumeration. This is consistent with a public news feed, but if the product later introduces private/friends-only images, this bucket configuration will leak them.

**Recommendation:**
Document the public-by-design decision. If private post images are added in the future, use a private bucket and proxy access through a signed-URL or Edge Function.

### 3.9 Obsolete baseline schema (SEC-2.9) — P1

**File:** `supabase/migrations/000_full_schema.sql`

**Description:**
The file is explicitly noted as obsolete in the conversation context. It contains stale policies, tables (`device_tokens`), and grants that are later altered or dropped. Relying on it as a reference creates audit drift.

**Recommendation:**
Archive `000_full_schema.sql` outside the `migrations/` folder (or rename it so Supabase ignores it) and generate a current baseline from the linked project when raw SQL tooling is available. Treat it as documentation, not source of truth.

### 3.10 `delete-account` partial-failure orphan risk (SEC-2.10) — P2

**File:** `supabase/functions/delete-account/index.ts` lines 280–322

**Description:**
The Edge Function deletes the user's `profiles` row (which cascades to many tables) and only afterwards calls `admin.auth.admin.deleteUser(user.id)`. If the Auth deletion fails after the profile deletion succeeds, the user is left unable to sign in or recover data, while much of their data is already gone.

**Impact:**
Partial account deletion; support burden; potential data-consistency issues.

**Recommendation:**
Reverse the order: delete the Auth user first. If Auth deletion succeeds, proceed to delete the profile and storage files. If Auth deletion fails, abort and return an error before touching relational data. Alternatively, wrap the relational cleanup in a transaction and perform Auth deletion only after the transaction commits (Supabase Auth is outside the Postgres transaction, so full atomicity is not possible; order still matters).

### 3.11 Additional lower-priority observations

| ID | Observation | Severity | Notes |
|---|---|---|---|
| SEC-2.11 | `mark_all_delivered()` is a `SECURITY DEFINER` RPC that updates `conversation_members.last_delivered_at` for the current user only. It is correctly restricted by `user_id = auth.uid()` and is re-granted to `authenticated` in `20261221111636_remote_sync.sql`. | ✅ OK | Prior hypothesis "RLS-neutered" is not confirmed as a vulnerability. |
| SEC-2.12 | `create_call_log_message()` is `SECURITY DEFINER` and is idempotent via `type = 'call_log'` unique constraint. It cannot be forged by unauthenticated users because direct `messages` insertion lacks a `call_id` allowance and the function is not granted to `anon`. | ✅ OK | Hypothesis "call_log RLS bypass" not confirmed. |
| SEC-2.13 | `start_call()` (private) checks membership of both caller/callee and blocked relationship via `check_private_call_allowed` trigger. Group calls use `start_group_call()` with separate checks. | ✅ OK | Hypothesis "start_call auth" not confirmed as a vulnerability. |
| SEC-2.14 | `messages` has `GRANT DELETE, UPDATE` but no matching RLS policies, so direct client `delete()`/`update()` will be denied. This is safe but noisy. | P2 | Clean up grants to match policies. |
| SEC-2.15 | `user_presence` and `push_deliveries` have RLS enabled and no policies; only `service_role` and `SECURITY DEFINER` functions access them. | ✅ OK | Document pattern. |
| SEC-2.16 | `send-call-notification`, `send-push-notification`, and `cleanup-post-images` are configured with `verify_jwt = false` in `supabase/config.toml` and authenticate via `x-webhook-secret`. The secret comparison uses a constant-time helper (`safeEqual`). | ✅ OK | Ensure the webhook secret is rotated and stored in Vault, not in function env plaintext. |
| SEC-2.17 | `generate-call-token` validates membership/participation before issuing a LiveKit token. For group calls it checks conversation membership and participant status `accepted`/`joining`/`joined`. | ✅ OK | CORS is `*`, which is acceptable for a public API but should be narrowed if possible. |
| SEC-2.18 | `translate-message` reads messages with `service_role`, checks `conversation_members` membership, and writes to `message_translations`. | ✅ OK |  |
| SEC-2.19 | `register_push_token` deletes other users' duplicate tokens, preventing token theft/poisoning. | ✅ OK |  |

---

## 4. Vulnerability Register

| ID | Title | Severity | Likelihood | Impact | Status |
|---|---|---|---|---|---|
| SEC-2.1 | Lost `FOR UPDATE` in call state machine | High | Medium | Data corruption, incorrect call billing/logs | **Open** |
| SEC-2.2 | Admin group RPCs granted to `anon` | High | Low (requires auth bypass) | Privilege escalation, group takeover | **Open** |
| SEC-2.3 | Groups can include blocked users | High | High | Harassment, block bypass | **Open** |
| SEC-2.4 | Direct conversations ignore blocks | High | High | Harassment, block bypass | **Open** |
| SEC-2.5 | Missing `chat-images` / `avatars` bucket migrations | High | Low (prod likely manual) | Broken fresh deploys, unversioned policies | **Open** |
| SEC-2.6 | `conversation_has_block` ignores groups | Medium | High | Inconsistent blocking UX | **Open** |
| SEC-2.7 | Stale broad grants in obsolete baseline | Medium | Low | Defense-in-depth erosion | **Open** |
| SEC-2.8 | `post-images` public by design | Medium | High | Any future private image leaks | **Open / by design** |
| SEC-2.9 | Obsolete `000_full_schema.sql` baseline | Medium | Medium | Audit drift, deployment mistakes | **Open** |
| SEC-2.10 | `delete-account` partial-failure orphan risk | Low | Low | Support burden, inconsistent state | **Open** |

---

## 5. Remediation Roadmap

### Immediate (before next production deploy)
1. **SEC-2.1** — Restore `FOR UPDATE` in `end_call` and `update_call_status` while preserving group-call rejection.
2. **SEC-2.2** — Revoke all group-management RPCs from `anon`.
3. **SEC-2.3 / SEC-2.4** — Add `blocked_users` checks to `create_direct_conversation`, `create_group`, and `add_group_members`.
4. **SEC-2.5** — Create idempotent migrations for `chat-images` and `avatars` buckets with RLS policies mirroring `chat-audio`/`chat-files`.

### Short term (within 1–2 sprints)
5. **SEC-2.6** — Define and implement group block semantics; update `conversation_has_block` or create a group-aware helper.
6. **SEC-2.7** — Hardening migration: revoke stale direct table grants and align them with RLS policies.
7. **SEC-2.9** — Remove or archive `000_full_schema.sql` from the active migration chain; generate a fresh baseline from production when tooling allows.

### Medium term
8. **SEC-2.10** — Reorder `delete-account` cleanup (Auth first, then relational/storage).
9. **SEC-2.8** — Review whether `post-images` should remain public; add documentation or migrate to private bucket + signed URLs if needed.
10. Add automated SQL regression tests for:
    - `FOR UPDATE` presence in critical functions,
    - no sensitive RPC granted to `anon`,
    - bucket creation and policy existence.

---

## 6. Production NOT TESTED Items

The following were not verified against the live database and should be confirmed manually or via a future safe read-only script:

- Exact current source of `public.end_call`, `public.update_call_status`, `public.start_call`, and `public.create_call_log_message` in production.
- Current RLS policies on `calls`, `messages`, `conversations`, `conversation_members`, `profiles`.
- Current grants on functions and tables, especially whether `anon` still has `EXECUTE` on group-management functions.
- Existence and configuration of `chat-images` and `avatars` buckets in production.
- Whether `000_full_schema.sql` is still part of the applied migration history.
- Whether any ad-hoc database changes (outside migrations) have modified policies, grants, or functions.

---

## 7. Conclusion

Yacu's Supabase backend follows a generally sound authorization model: RLS is enabled, most writes are forced through `SECURITY DEFINER` RPCs, and direct `anon` access is progressively removed. The highest risks are **regressions** in the call-state machine and **gaps** in group/direct block enforcement, combined with missing storage-bucket migrations and lingering `anon` grants on sensitive functions. Addressing the P0 items in the Immediate roadmap will materially reduce the attack surface. No changes were made during this audit; all remediation requires explicit approval and should be validated with `npx tsc --noEmit`, `npx expo lint`, and a staging migration dry-run before production deployment.
