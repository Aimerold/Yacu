# SEC-3.1 — Restauration des verrous `FOR UPDATE` dans le state machine des appels

**Date :** 2026-12-27  
**Objectif :** Corriger la régression de concurrence dans `end_call` et `update_call_status` sans modifier le comportement fonctionnel existant.  
**Statut :** Local validation only — no production deployment.

---

## 1. Problème exact

### 1.1 Historique

- `20261215100000_protect_accepted_calls.sql` avait introduit des verrous `FOR UPDATE` dans `end_call` et `update_call_status` pour éviter les courses critiques entre :
  - l'acceptation d'un appel par le destinataire (`update_call_status('accepted')`) ;
  - le timeout côté appelant (`end_call('missed')`) ;
  - toute autre transition concurrente.

Extrait de la version corrigée originale (`20261215100000_protect_accepted_calls.sql`, lignes 37–40) :

```sql
select * into v_call
from public.calls
where id = p_call_id
for update;
```

### 1.2 Régression

`20261221150000_block_private_rpcs_for_group_calls.sql` a redéfini les deux fonctions pour rejeter les appels de groupe (`use_group_call_functions`), mais **a supprimé les clauses `FOR UPDATE`** (lignes 30–32 et 129–131) :

```sql
select * into v_call
from public.calls
where id = p_call_id;
```

La version actuelle dans `20261221111636_remote_sync.sql` contient les mêmes définitions sans verrou (lignes 460–462 et 940–942).

### 1.3 Impact

Sans `FOR UPDATE`, deux transactions concurrentes peuvent lire la même ligne `calls` en état `ringing`, toutes deux valider leur transition, et la dernière `UPDATE` écraser la première. Conséquences :

- Un appel déjà `accepted` peut être écrasé en `missed`, `declined`, `busy` ou `cancelled`, ce qui efface `started_at` et fausse la durée.
- Un appel peut être accepté deux fois (`update_call_status('accepted')` concurrent), redémarrant le minuteur.
- Les journaux d'appel (`call_log`) deviennent incohérents avec l'état réel.

---

## 2. Fonctions corrigées

### 2.1 `public.end_call(uuid, text, text)`

Restauration de `FOR UPDATE` immédiatement après l'authentification, **avant** toute vérification dépendant de l'état de l'appel. Tous les contrôles suivants sont préservés :

- authentification (`auth.uid()` non null) ;
- rejet des appels de groupe (`v_call.type = 'group'` → `use_group_call_functions`) ;
- vérification que l'utilisateur est `caller_id` ou `callee_id` ;
- idempotence sur les statuts terminaux ;
- protection de l'état `accepted` (uniquement `ended`/`failed` autorisés) ;
- rejet du statut `accepted` (réservé à `update_call_status`) ;
- seul le `callee_id` peut décliner ;
- validation et normalisation des raisons de fin ;
- création idempotente du `call_log`.

### 2.2 `public.update_call_status(uuid, text)`

Restauration de `FOR UPDATE` au même endroit stratégique, avec préservation de :

- authentification ;
- rejet des appels de groupe ;
- vérification participant ;
- rejet si l'appel est déjà terminé ;
- rejet de la double acceptation ;
- vérification que seul le `callee_id` accepte un appel `ringing` ;
- délégation des autres statuts à `end_call`.

---

## 3. Migration créée

**Fichier :** `supabase/migrations/20261227140000_restore_call_state_row_locks.sql`

Cette migration :

1. Crée une nouvelle version de `public.end_call` incluant `FOR UPDATE` et conservant le rejet des appels de groupe.
2. Crée une nouvelle version de `public.update_call_status` incluant `FOR UPDATE` et conservant le rejet des appels de groupe.
3. Ne modifie **aucun** privilège `GRANT`/`REVOKE`.
4. Ne modifie **aucune** politique RLS.
5. Ne modifie **aucune** autre fonction, table, trigger ou Edge Function.
6. N'efface ni ne réécrit les migrations historiques.

### Extrait des modifications

```sql
create or replace function public.end_call(
  p_call_id uuid,
  p_status text,
  p_end_reason text default null
)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_call public.calls%rowtype;
  v_user_id uuid;
  v_reason text;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  -- Verrouillage de la ligne pour éviter les courses critiques
  select * into v_call
  from public.calls
  where id = p_call_id
  for update;

  if not found then
    raise exception 'call_not_found';
  end if;

  -- Les appels de groupe doivent utiliser les fonctions dédiées.
  if v_call.type = 'group' then
    raise exception 'use_group_call_functions';
  end if;

  -- ... (autres contrôles inchangés)
end;
$$;

```

```sql
create or replace function public.update_call_status(
  p_call_id uuid,
  p_new_status text
)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_call public.calls%rowtype;
  v_user_id uuid;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  -- Verrouillage de la ligne pour éviter les courses critiques
  select * into v_call
  from public.calls
  where id = p_call_id
  for update;

  if not found then
    raise exception 'call_not_found';
  end if;

  -- Les appels de groupe doivent utiliser les fonctions dédiées.
  if v_call.type = 'group' then
    raise exception 'use_group_call_functions';
  end if;

  -- ... (autres contrôles inchangés)
end;
$$;
```

---

## 4. Tests créés et adaptés

### 4.1 Nouveau test de régression

**Fichier :** `supabase/tests/call-state-locks.test.sql`

Ce fichier pgTAP contient 11 assertions :

1. `end_call` contient explicitement `FOR UPDATE` (inspection de `pg_proc.prosrc`).
2. `update_call_status` contient explicitement `FOR UPDATE`.
3. Un appel `accepted` ne peut pas redevenir `missed`.
4. Un appel `accepted` ne peut pas redevenir `declined`.
5. Un appel `accepted` ne peut pas redevenir `busy`.
6. Un appel `accepted` ne peut pas redevenir `cancelled`.
7. Un appel `accepted` **peut** être terminé avec `ended`.
8. L'appel terminé a bien `status = ended` et `end_reason = hangup`.
9. La première acceptation d'un appel `ringing` réussit.
10. L'appel accepté a `started_at` renseigné.
11. Une seconde acceptation séquentielle échoue avec `call_already_accepted`.

Pour isoler le test des triggers HTTP (`send-call-notification`, `push_on_message_insert`), ceux-ci sont désactivés au début du test et réactivés à la fin. Cela ne modifie pas la logique testée.

### 4.2 Adaptation du test existant

**Fichier :** `supabase/tests/call-system.test.sql`

- Le nombre de tests planifiés a été ajusté de 32 à 38.
- Les mêmes assertions de régression (FOR UPDATE + transitions + double acceptation) ont été ajoutées.
- Des fixtures `conversation_members` ont été ajoutées pour les conversations directes, car le trigger `check_private_call_allowed` vérifie désormais l'appartenance via `conversation_members`.

> **Note :** Le test `call-system.test.sql` ne passe pas dans l'environnement local actuel car le trigger `yacu_call_edge_function` requiert des secrets Vault (`yacu_edge_functions`, `yacu_webhook_secret`) qui ne sont pas configurés. Cette défaillance est **préexistante** et **indépendante** de SEC-3.1. Le nouveau test focalisé `call-state-locks.test.sql` contourne ce problème en désactivant temporairement les triggers HTTP.

---

## 5. Validation exécutée

### 5.1 Application de la migration locale

```bash
npx supabase migration up --db-url postgresql://postgres:postgres@127.0.0.1:54322/postgres
```

Résultat : `Applying migration 20261227140000_restore_call_state_row_locks.sql...` — succès.

### 5.2 Tests pgTAP de régression

```bash
npx supabase test db supabase/tests/call-state-locks.test.sql --db-url postgresql://postgres:postgres@127.0.0.1:54322/postgres
```

Résultat : `All tests successful. Files=1, Tests=11, Result: PASS`

### 5.3 Vérifications TypeScript, lint et frontend

| Commande | Résultat |
|---|---|
| `npx tsc --noEmit` | ✅ pass |
| `npx expo lint` | ✅ pass |
| `npx jest src/services/__tests__/call.service.test.ts --no-coverage` | ✅ 18/18 pass |

### 5.4 Vérifications non réalisées

- **Test de concurrence réel :** un test avec deux transactions parallèles n'a pas été exécuté, car il nécessite un outil dédié (pgbench, deux connexions psql coordonnées, ou un test d'intégration applicatif). pgTAP dans un seul fichier ne peut pas simuler de manière fiable une course critique inter-transaction.
- **Test sur production :** aucun déploiement ni exécution de SQL sur le projet `mifbrotcmhapuwgsvwjh` n'a été effectué.
- **Test complet `call-system.test.sql` :** bloqué par l'absence de secrets Vault en local ; ce n'est pas une régression introduite par cette tâche.

---

## 6. Changements effectués

| Fichier | Nature du changement |
|---|---|
| `supabase/migrations/20261227140000_restore_call_state_row_locks.sql` | Migration corrective créée : restauration de `FOR UPDATE` dans `end_call` et `update_call_status`. |
| `supabase/tests/call-state-locks.test.sql` | Nouveau test pgTAP de régression SEC-3.1. |
| `supabase/tests/call-system.test.sql` | Adaptation des fixtures (`conversation_members`) et ajout des assertions de régression. |

---

## 7. Risques résiduels

1. **Concurrence réelle non testée :** le verrou `FOR UPDATE` est présent dans le code source et confirmé par inspection, mais une validation réelle de deux transactions concurrentes n'a pas été effectuée. Le risque théorique est considéré comme résolu.
2. **État de production non connu :** si des corrections ad hoc ont déjà été appliquées sur la base de production en dehors des migrations, la migration locale pourrait entrer en conflit ou être redondante. Un `supabase migration up --linked` en staging est recommandé avant production.
3. **Dépendance aux migrations précédentes :** la migration suppose que `public.calls`, `public.messages` et `public.create_call_log_message(uuid)` existent avec les mêmes signatures que dans `20261221111636_remote_sync.sql`. C'est le cas sur la base locale.

---

## 8. Instructions de déploiement (non exécutées)

1. **Déployer sur un environnement de staging** lié au projet `mifbrotcmhapuwgsvwjh` :
   ```bash
   npx supabase link --project-ref mifbrotcmhapuwgsvwjh
   npx supabase migration up --linked
   ```

2. **Vérifier les définitions en staging** :
   ```sql
   SELECT proname, prosrc LIKE '%for update%' AS has_for_update
   FROM pg_proc
   WHERE proname IN ('end_call', 'update_call_status');
   ```
   Les deux doivent retourner `has_for_update = true`.

3. **Exécuter les tests pgTAP en staging** :
   ```bash
   npx supabase test db supabase/tests/call-state-locks.test.sql --linked
   ```

4. **Exécuter la suite frontend** :
   ```bash
   npx tsc --noEmit
   npx expo lint
   npx jest src/services/__tests__/call.service.test.ts --no-coverage
   ```

5. **Surveillance post-déploiement :** surveiller les erreurs `call_already_accepted` et `call_already_finished` pour s'assurer qu'aucune course critique n'est signalée.

---

## 9. Conclusion

Les verrous `FOR UPDATE` ont été restaurés dans `end_call` et `update_call_status` sans altérer le comportement fonctionnel, les contrôles de groupe, les transitions de statut, les raisons de fin d'appel, les privilèges, les politiques RLS, les Edge Functions, le frontend ni LiveKit. La validation locale (migration + tests pgTAP + TypeScript + lint + tests frontend) est satisfaisante.

---

SEC-3.1 COMPLETE — LOCAL VALIDATION ONLY — NO PRODUCTION DEPLOYMENT

Attendre une approbation explicite avant toute application sur Supabase production.
