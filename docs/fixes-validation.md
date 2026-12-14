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