# Validation des tests SQL amitiés — 14 décembre 2026

Base : projet Supabase mifbrotcmhapuwgsvwjh (production)
Migration appliquée : 20261214000000_create_friendships.sql
Comptes test : A = <uuid_a>, B = <uuid_b>

| # | Test | Résultat attendu | Résultat obtenu | Statut |
|---|------|------------------|-----------------|--------|
| 1 | RLS SELECT | 0 | 0 | OK |
| 2 | Envoi/réception | >= 1 | 1 | OK |
| 3 | Acceptation/refus | forbidden puis accepted | forbidden puis accepted | OK |
| 4 | Double relation | accepted | accepted | OK |
| 5 | Suppression ami | ok puis not_friends | not_friends | OK |
| 6 | Trigger blocage | 0 | 0 | OK |
| 7 | Limite 50 | too_many_requests | non exécuté — nécessite 50 profils existants | NON EXÉCUTÉ |
| 8 | Auto-relation | invalid_user | invalid_user | OK |
| 9 | Unicité paire | violation unicité | duplicate key | OK |
| 10 | Cascade profiles | 0 | 0 | OK |

Notes : 9/10 tests exécutés et confirmés OK. Le test 7 n'a pas pu être exécuté car il nécessite 50 profils existants (échec FK avec `gen_random_uuid()`).

---

# Points fermés sans tests SQL (code / déploiement)

| Code | Point | Statut | Preuve | Commit | Date de fermeture |
|---|---|---|---|---|---|
| P0-3 | `delete-account` nettoie les 5 buckets | FERMÉ | `supabase/functions/delete-account/index.ts:25-29` (liste des buckets) ; `:155-195` (nettoyage) | `22c0381` | 13 déc 2026 |
| P1-1 | `search_available_users` filtre les blocages bilatéraux | FERMÉ | `supabase/migrations/20261213150000_search_available_users_exclude_blocked.sql:55-66` (NOT EXISTS blocked_users) ; migration appliquée en prod | `22c0381` | 13 déc 2026 |
| P1-2 | `generate-call-token` importe `npm:@supabase/supabase-js@2` | FERMÉ | `supabase/functions/generate-call-token/index.ts:1` | `8bc9437` | 14 déc 2026 |
| P1-3 | Canal Android `messages_v2` sans son personnalisé | FERMÉ | `app.json:56` (`defaultChannel: "messages_v2"`) ; aucune propriété `sound` dans la config messages | `22c0381` | 13 déc 2026 |
| P1-4 | CI GitHub avec Jest complet | FERMÉ | `.github/workflows/ci.yml:34-35` (`npm test -- --ci --coverage --runInBand`) | `8bc9437` | 14 déc 2026 |

---

# Bug acceptation d'appel — course critique

Migration : `20261215010000_fix_end_call_accepted_race.sql`
Date : 15 décembre 2026

## Scenario

L'appelant dispose d'un timeout client de 45 s (`src/features/calls/hooks/useCallStatus.ts:24`).
Si le callee accepte l'appel mais que le client caller n'a pas encore recu l'evenement Realtime,
le timeout expire et appelle `end_call('missed', 'timeout')`. Sans protection, cet appel ecrase
`accepted` par `missed`.

## Tests SQL

### Test A — rejet de l'ecrasement `accepted -> missed`

```sql
-- Creer un appel deja accepte
insert into public.calls (conversation_id, caller_id, callee_id, status, created_at)
values ('<UUID_CONV>', '<UUID_CALLER>', '<UUID_CALLEE>', 'accepted', now());

-- Remplacer <UUID_CALL> par l'id genere, puis executer :
select public.end_call('<UUID_CALL>', 'missed', 'timeout');
-- Resultat attendu : exception 'call_already_accepted'
```

### Test B — transition `accepted -> ended` autorisee

```sql
select public.end_call('<UUID_CALL>', 'ended', 'hangup');
-- Resultat attendu : succes, status final = 'ended'
```

## Resultats

| # | Test | Resultat attendu | Resultat obtenu | Statut |
|---|------|--------------------|-----------------|--------|
| A | `accepted -> missed` | exception 'call_already_accepted' | exception 'call_already_accepted' (statut après : accepted) | OK |
| B | `accepted -> ended` | status = 'ended' | status = 'ended' | OK |