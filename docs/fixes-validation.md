# Validation des tests SQL amitiés — 14 décembre 2026

Base : projet Supabase mifbrotcmhapuwgsvwjh (production)
Migration appliquée : 20261214000000_create_friendships.sql
Comptes test : A = <uuid_a>, B = <uuid_b>

| # | Test | Résultat attendu | Résultat obtenu | Statut |
|---|------|------------------|-----------------|--------|
| 1 | RLS SELECT | 0 | | |
| 2 | Envoi/réception | >= 1 | | |
| 3 | Acceptation/refus | forbidden puis accepted | | |
| 4 | Double relation | accepted | | |
| 5 | Suppression ami | ok puis not_friends | | |
| 6 | Trigger blocage | 0 | | |
| 7 | Limite 50 | too_many_requests | | |
| 8 | Auto-relation | invalid_user | | |
| 9 | Unicité paire | violation unicité | | |
| 10 | Cascade profiles | 0 | | |

Notes : ...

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
| A | `accepted -> missed` | exception 'call_already_accepted' | | |
| B | `accepted -> ended` | status = 'ended' | | |