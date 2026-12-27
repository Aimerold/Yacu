# SEC-3.2 — Sécurisation des permissions des RPC de gestion des groupes

**Date :** 2026-12-27  
**Objectif :** Révoquer les privilèges `EXECUTE` inutiles du rôle PostgreSQL `anon` sur les fonctions RPC de gestion des groupes, tout en préservant l'accès pour `authenticated` et `service_role`.  
**Référence :** `docs/audit-security-2026-12-27.md`, finding SEC-2.2.  
**Verdict :** `SEC-3.2 COMPLETE — LOCAL VALIDATION PASSED — NO PRODUCTION DEPLOYMENT`

---

## 1. Analyse initiale

### 1.1 Fonctions examinées

| Fonction | Définition actuelle | Contrôles `auth.uid()` | Appels frontend | Privilèges source `anon` |
|---|---|---|---|---|
| `promote_to_admin(uuid, uuid)` | `20261207120000_group_admin_and_avatars.sql:17-48` | Vérifie admin du groupe | `src/services/group.service.ts:127` | `GRANT ALL ... TO anon` (lignes 189-191) |
| `demote_from_admin(uuid, uuid)` | `20261207120000_group_admin_and_avatars.sql:54-103` | Vérifie admin + non auto-rétrogradation + dernier admin | `src/services/group.service.ts:140` | `GRANT ALL ... TO anon` (lignes 194-196) |
| `add_group_members(uuid, uuid[])` | `20261221111636_remote_sync.sql:94-126` | Vérifie admin du groupe | `src/services/group.service.ts:73` | `GRANT ALL ... TO anon` hérité de `000_full_schema.sql:2152-2154` |
| `remove_group_member(uuid, uuid)` | `20261221111636_remote_sync.sql:811-843` | Vérifie admin du groupe | `src/services/group.service.ts:86` | `GRANT ALL ... TO anon` hérité de `000_full_schema.sql:2347-2349` |
| `update_group(uuid, text, text)` | `20261221111636_remote_sync.sql:980-1008` | Vérifie admin du groupe | `src/services/group.service.ts:113` | `GRANT ALL ... TO anon` hérité de `000_full_schema.sql:2398-2400` |
| `is_conversation_admin(uuid)` | `20261221010000_secure_conversation_members.sql:7-21` | Vérifie admin dans un groupe | Appelé indirectement par RLS/policies | `GRANT ALL ... TO anon` hérité de `000_full_schema.sql:2288-2290` |
| `is_group_avatar_admin(text)` | `20261207120000_group_admin_and_avatars.sql:136-153` | Vérifie admin du groupe | Utilisé par RLS storage | `GRANT ALL ... TO anon` (lignes 199-201) |
| `get_group_members(uuid)` | `20261221111636_remote_sync.sql:589-618` | Vérifie membre du groupe | `src/services/group.service.ts:50` | `GRANT ALL ... TO anon` hérité de `000_full_schema.sql:2264-2266` |
| `leave_group(uuid)` | `20261221111636_remote_sync.sql:765-788` | Vérifie groupe actif, puis supprime son propre membership | `src/services/group.service.ts:95` | `GRANT ALL ... TO anon` hérité de `000_full_schema.sql:2306-2308` |

### 1.2 Problèmes confirmés

1. **Neuf fonctions ont un privilège `EXECUTE` explicite pour `anon`.**
   - Cinq via `000_full_schema.sql`.
   - Quatre via `20261207120000_group_admin_and_avatars.sql`.
2. **Aucune migration ultérieure ne révoque ces privilèges** pour aucune des neuf fonctions.
3. **`is_conversation_admin` et `is_group_avatar_admin`** sont utilisées dans des policies RLS (`storage.objects`, `conversation_members`). Même si elles sont `SECURITY DEFINER`, leur accès à `anon` n'est pas requis par l'application et constitue une surface d'attaque supplémentaire.
4. **`ALTER DEFAULT PRIVILEGES`** dans `000_full_schema.sql:2522-2525` accorde automatiquement `ALL ON FUNCTIONS` à `anon` dans le schéma `public`. Cela signifie que toute future fonction créée par `postgres` serait exécutable par `anon` tant que la migration ne révoque pas explicitement.

### 1.3 Justification des accès conservés

| Rôle | Justification |
|---|---|
| `authenticated` | Toutes les fonctions sont appelées par le client mobile authentifié (`src/services/group.service.ts`) ou indirectement via des policies RLS. |
| `service_role` | Nécessaire pour les opérations administratives, les migrations futures, le débogage et l'usage éventuel depuis les Edge Functions. |
| `anon` | Aucun flux utilisateur ne s'authentifie comme `anon`. Leur accès est injustifié. |
| `public` | Hérite des DEFAULT PRIVILEGES et peut indirectement donner accès à `anon`. Doit être révoqué. |

---

## 2. Modifications réalisées

### 2.1 Migration corrective

**Fichier :** `supabase/migrations/20261227150000_secure_group_rpc_privileges.sql`

Cette migration :

1. Révoque `ALL` à `anon` sur les 9 fonctions sensibles.
2. Révoque `ALL` à `public` sur les 9 fonctions sensibles (élimine l'héritage indirect via DEFAULT PRIVILEGES).
3. Accorde explicitement `EXECUTE` à `authenticated` et `service_role` pour préserver les fonctionnalités.
4. Modifie les `DEFAULT PRIVILEGES` sur le schéma `public` pour ne plus accorder automatiquement les privilèges de fonctions à `anon`.

### 2.2 Tests de régression

**Fichier :** `supabase/tests/group-rpc-privileges.test.sql`

Tests pgTAP ajoutés (35 assertions) :

- 9 assertions : absence d'`EXECUTE` pour `anon` sur chaque fonction.
- 9 assertions : conservation d'`EXECUTE` pour `authenticated` sur chaque fonction.
- 9 assertions : conservation d'`EXECUTE` pour `service_role` sur chaque fonction.
- 4 assertions : inspection directe des ACL dans `pg_proc`.
- 4 assertions : non-régression d'appels effectifs par un utilisateur authentifié (création de fixtures, `get_group_members`, `update_group`, `leave_group`, vérification du nom mis à jour).

---

## 3. Validation locale

### 3.1 Application de la migration

```bash
npx supabase migration up --db-url postgresql://postgres:postgres@127.0.0.1:54322/postgres
```

Résultat : `Applying migration 20261227150000_secure_group_rpc_privileges.sql...` — succès.

### 3.2 Tests pgTAP

```bash
npx supabase test db supabase/tests/group-rpc-privileges.test.sql --db-url postgresql://postgres:postgres@127.0.0.1:54322/postgres
```

Résultat :

```text
All tests successful.
Files=1, Tests=35, Result: PASS
```

### 3.3 Vérifications TypeScript, lint et frontend

| Commande | Résultat |
|---|---|
| `npx tsc --noEmit` | ✅ pass |
| `npx expo lint` | ✅ pass |
| `npx jest src/services/__tests__/group.service.test.ts --no-coverage` | ✅ 3/3 pass |
| `npx jest src/services/__tests__/call.service.test.ts --no-coverage` | ✅ 18/18 pass |

### 3.4 Vérifications non réalisées

- **Production :** aucune modification n'a été appliquée sur le projet `mifbrotcmhapuwgsvwjh`.
- **Tests end-to-end :** non exécutés car dépendent d'un environnement mobile/simulateur.

---

## 4. Fichiers modifiés

| Fichier | Nature du changement |
|---|---|
| `supabase/migrations/20261227150000_secure_group_rpc_privileges.sql` | Migration corrective : révocation des privilèges `anon`/`public` et conservation de `authenticated`/`service_role`. |
| `supabase/tests/group-rpc-privileges.test.sql` | Nouveau test pgTAP de régression SEC-3.2. |

---

## 5. Risques résiduels

1. **Défaut par défaut des futures fonctions :** les `ALTER DEFAULT PRIVILEGES` dans `000_full_schema.sql` pour `TABLES` et `SEQUENCES` continuent d'accorder `ALL` à `anon`. Bien que RLS limite l'impact, cela reste une hygiène à traiter globalement (hors périmètre SEC-3.2).
2. **État de production inconnu :** si des correctifs ad hoc avaient déjà révoqué ces privilèges en production, la migration sera idempotente et sans effet. Si ce n'est pas le cas, elle applique la correction de manière contrôlée.
3. **Dépendance aux rôles :** la migration suppose que les rôles `anon`, `authenticated` et `service_role` existent, ce qui est standard dans Supabase.

---

## 6. Instructions de déploiement (non exécutées)

1. **Déployer sur un environnement de staging** lié au projet `mifbrotcmhapuwgsvwjh` :
   ```bash
   npx supabase link --project-ref mifbrotcmhapuwgsvwjh
   npx supabase migration up --linked
   ```

2. **Vérifier les ACL en staging** :
   ```sql
   SELECT proname, proacl::text
   FROM pg_proc
   WHERE proname IN (
     'promote_to_admin','demote_from_admin','add_group_members',
     'remove_group_member','update_group','is_conversation_admin',
     'is_group_avatar_admin','get_group_members','leave_group'
   )
   ORDER BY proname;
   ```
   Aucune ligne ne doit contenir `anon=`.

3. **Exécuter les tests pgTAP en staging** :
   ```bash
   npx supabase test db supabase/tests/group-rpc-privileges.test.sql --linked
   ```

4. **Exécuter la suite frontend** :
   ```bash
   npx tsc --noEmit
   npx expo lint
   npx jest src/services/__tests__/group.service.test.ts --no-coverage
   ```

---

## 7. Conclusion

Les privilèges excessifs du rôle `anon` sur les neuf fonctions RPC de gestion des groupes ont été révoqués. L'accès pour les utilisateurs authentifiés et pour `service_role` est conservé. Les tests pgTAP, TypeScript, lint et Jest passent en local. Aucune modification n'a été effectuée sur Supabase production.

---

SEC-3.2 COMPLETE — LOCAL VALIDATION PASSED — NO PRODUCTION DEPLOYMENT
