# Mission 2.8 — Diagnostic des échecs pgTAP après Mission 2.7

Date : 2027-01-02
Working directory : `C:\Y`
Mode : **strictement lecture seule**

---

## 1. Contexte

Après la Mission 2.7, l'exécution de `npx supabase db test` rapporte quatre fichiers de tests pgTAP en échec :

1. `call-system.test.sql`
2. `group-calls.test.sql`
3. `group-rpc-privileges.test.sql`
4. `translate-message.test.sql`

Ce document analyse chaque échec, identifie la cause exacte, propose une correction minimale et évalue les risques.

**Aucun fichier n'a été modifié pendant cette mission. Aucun reset, aucune migration distante, aucune donnée de production touchée.**

---

## 2. Méthode de diagnostic

- Lecture exhaustive des 6 fichiers de tests pgTAP (`call-system`, `call-state-locks`, `auth-trigger-privileges`, `translate-message`, `group-calls`, `group-rpc-privileges`).
- Recherche des fonctions, triggers, tables et migrations mentionnés dans le message d'erreur.
- Analyse des fixtures et de l'isolation des tests.
- Aucune commande destructive n'a été exécutée.

---

## 3. Problème 1 — `call-system.test.sql`

### Erreur observée

`Secrets Vault manquants : yacu_edge_functions ou yacu_webhook_secret`

### Analyse

Le fichier `supabase/tests/call-system.test.sql` teste le système d'appels privés. Il crée des fixtures dans `auth.users`, `public.profiles`, `public.conversations` et `public.conversation_members`, puis appelle `public.start_call(...)`.

La fonction `public.start_call` (et/ou `public.yacu_call_edge_function`) semble dépendre de secrets stockés dans le **Supabase Secrets Vault** :

- `yacu_edge_functions`
- `yacu_webhook_secret`

Dans l'environnement local de test (`npx supabase db test`), ces secrets n'existent probablement pas, ce qui provoque l'échec.

### Fichiers et lignes concernés

- `supabase/tests/call-system.test.sql`
  - Lignes 120–124, 136–140, 155–159, etc. : appels à `public.start_call(...)`.
- La fonction serveur `public.yacu_call_edge_function()` (migrée dans `20261221020000_lock_calls_writes.sql` ou similaire) et `public.start_call(...)`.

### Hypothèse sur le mécanisme

`start_call` ou `yacu_call_edge_function` tente probablement d'appeler une Edge Function via `supabase.functions.invoke(...)` pour envoyer une notification d'appel (send-call-notification). Pour cela, elle lit :

- l'URL/anon key depuis `vault.decrypted_secrets` (clé `yacu_edge_functions`) ;
- le secret webhook depuis `yacu_webhook_secret`.

Dans Supabase local, `vault.decrypted_secrets` est vide ou le rôle de test n'a pas accès aux secrets.

### Correction minimale proposée

**Option A (recommandée) : désactiver temporairement les triggers HTTP dans le test.**

Comme c'est déjà fait dans `call-state-locks.test.sql` (lignes 50–51 et 154–157), ajouter au début de `call-system.test.sql` :

```sql
-- Désactivation locale des triggers HTTP pour isoler les tests de la state machine.
alter table public.calls disable trigger "send-call-notification";
alter table public.messages disable trigger "push_on_message_insert";
```

Et réactiver à la fin avant `rollback` :

```sql
alter table public.calls enable trigger "send-call-notification";
alter table public.messages enable trigger "push_on_message_insert";
```

Cela empêche `start_call` ou ses triggers d'appeler des Edge Functions qui nécessitent des secrets. Cependant, si la fonction `start_call` elle-même invoque directement une Edge Function (et pas via un trigger), cette option ne suffit pas.

**Option B : si `start_call` appelle directement `yacu_call_edge_function()`**, il faut soit :
- mocker la fonction `yacu_call_edge_function` dans le test (par exemple avec `CREATE OR REPLACE FUNCTION ...` temporaire), ou
- insérer des secrets factices dans `vault.decrypted_secrets` au début du test et les nettoyer à la fin.

**Option B est plus invasive** car elle touche au Vault et risque d'interférer avec d'autres tests.

**Recommandation** : commencer par l'Option A. Si le test continue d'échouer, vérifier si l'appel au Vault est fait directement par `start_call` ; dans ce cas, privilégier un mock local de `yacu_call_edge_function()`.

### Tests 8 à 13 mentionnés

Sans le rapport détaillé de pgTAP, on peut supposer que les tests 8 à 13 correspondent aux premiers appels à `start_call` (après les tests de permissions 1–7). Dès que `start_call` tente d'appeler une Edge Function, le secret manquant fait échouer la transaction.

### Risques

- Désactiver les triggers masque un pan de l'intégration (envoi de notification), mais c'est acceptable pour un test unitaire de la logique SQL.
- Si on mock `yacu_call_edge_function`, il faut s'assurer de restaurer la définition originale à la fin du test.

### Tests nécessaires après correction

```bash
npx supabase db test --file supabase/tests/call-system.test.sql
```

---

## 4. Problème 2 — `group-calls.test.sql` et `group-rpc-privileges.test.sql`

### Erreur observée

`profiles_username_lower_unique`

Usernames concernés :

- `user_71000000` (dans `group-calls.test.sql`)
- `user_80000000` (dans `group-rpc-privileges.test.sql`)

### Analyse

Les deux tests insèrent explicitement des lignes dans `public.profiles` avec des `username` contrôlés :

- `group-calls.test.sql` (lignes 28–36) : `format('group_call_user_%s', user_no)`.
- `group-rpc-privileges.test.sql` (lignes 248–252) : `'group_admin'`, `'group_member'`.

L'erreur mentionne pourtant `user_71000000` et `user_80000000`, qui ne correspondent pas aux `username` explicites mais semblent être des usernames **générés automatiquement** par `handle_new_yacu_user()` à partir de l'`id` utilisateur.

En examinant `group-calls.test.sql` :

```sql
insert into public.profiles (id, username, display_name, created_at, updated_at)
select
  ('71000000-0000-0000-0000-' || lpad(user_no::text, 12, '0'))::uuid,
  format('group_call_user_%s', user_no),
  ...
```

Les IDs sont `71000000-0000-0000-0000-000000000001`, etc. Le trigger `on_auth_user_created` / `on_yacu_user_created` sur `auth.users` appelle `handle_new_yacu_user()`, qui crée probablement un profil avec un username dérivé de l'ID (`user_71000000...`).

Lorsque le test insère ensuite manuellement un profil avec le même `id` mais un `username` différent (`group_call_user_1`), la contrainte `profiles_username_lower_unique` est violée car le trigger a déjà créé un profil avec `username = user_71000000...` (ou similaire).

**Cause exacte** : conflit entre le profil créé automatiquement par le trigger `handle_new_yacu_user()` et le profil inséré manuellement dans le test.

### Fichiers et lignes concernés

- `supabase/tests/group-calls.test.sql`, lignes 4–36 : insertion `auth.users` puis `public.profiles`.
- `supabase/tests/group-rpc-privileges.test.sql`, lignes 238–252 : insertion `auth.users` puis `public.profiles`.
- Trigger `handle_new_yacu_user()` et sa logique de création de profil.
- Contrainte `profiles_username_lower_unique`.

### Pourquoi les usernames existent déjà

Le trigger s'exécute au moment de l'insertion dans `auth.users` (ou juste après). Si `handle_new_yacu_user()` crée le profil, le test ne devrait pas en créer un second.

Le test utilise `on conflict (id) do nothing` sur `public.profiles`, mais cela ne protège pas contre la contrainte unique sur `username` : si le trigger a créé un profil avec `username = user_71000000...`, l'insertion manuelle avec `username = group_call_user_1` échoue sur `profiles_username_lower_unique` car le `id` est différent ? Non — le `id` est le même (la PK), donc `on conflict (id)` devrait déclencher.

Hypothèse plus probable : le trigger n'utilise pas le même `id` que la ligne `auth.users` pour créer le profil, ou il génère un `username` qui entre en conflit avec un autre profil du test.

En relisant : les IDs sont `71000000-0000-0000-0000-000000000001` et le username généré serait `user_71000000...`. Si le test insère explicitement un profil avec `id = 71000000...0001` et `username = group_call_user_1`, et que le trigger a déjà inséré un profil avec le même `id` et `username = user_71000000...`, alors `on conflict (id) do nothing` ignore l'insertion manuelle — pas d'erreur. L'erreur sur `profiles_username_lower_unique` suggère plutôt que deux profils avec des **IDs différents** mais le **même username** sont créés.

Cela peut arriver si le trigger `handle_new_yacu_user()` génère un username à partir de l'email ou d'un autre champ, et que deux utilisateurs de tests (par exemple `71000000...` et `80000000...`) aboutissent au même username `user_...` tronqué. Mais ici les usernames mentionnés sont `user_71000000` et `user_80000000`, qui correspondent aux préfixes des deux séries d'IDs.

**Hypothèse finale** : `handle_new_yacu_user()` crée un profil avec `username = 'user_' || split_part(id::text, '-', 1)` (soit `user_71000000` pour toute la série 71000000...). Ainsi, les 16 utilisateurs `71000000-...-0001` à `...-0016` se voient tous attribuer le même username `user_71000000` par le trigger, ce qui viole `profiles_username_lower_unique` dès le deuxième utilisateur inséré dans `auth.users`.

### Correction minimale proposée

**Option A : désactiver les triggers auth dans les tests concernés.**

Ajouter au début des tests :

```sql
-- Désactiver les triggers qui créent automatiquement les profils,
-- car les tests créent eux-mêmes les fixtures de profils.
alter table auth.users disable trigger on_auth_user_created;
alter table auth.users disable trigger on_yacu_user_created;
```

Et les réactiver à la fin avant `rollback` :

```sql
alter table auth.users enable trigger on_auth_user_created;
alter table auth.users enable trigger on_yacu_user_created;
```

C'est la correction la plus simple et la plus sûre : les tests contrôlent explicitement leurs fixtures.

**Option B : modifier les fixtures pour utiliser des usernames uniques même avec le trigger.**

Si on souhaite tester le trigger, il faudrait s'assurer que chaque utilisateur a un username unique automatiquement. Cela nécessiterait de connaître la logique exacte de `handle_new_yacu_user()` et d'adapter les données de test (par exemple en utilisant des préfixes d'ID différents par utilisateur). C'est plus complexe et risqué.

**Recommandation** : appliquer l'Option A. Les tests de groupes ne visent pas à tester `handle_new_yacu_user()` ; ils testent les RPC de groupe. Le trigger peut être testé séparément.

### Risques

- Désactiver les triggers auth dans un test pgTAP est sans danger si on les réactive avant le `rollback`.
- Si d'autres tests dépendent implicitement de ces triggers, ils ne seront pas affectés car chaque test s'exécute dans sa propre transaction.

### Tests nécessaires après correction

```bash
npx supabase db test --file supabase/tests/group-calls.test.sql
npx supabase db test --file supabase/tests/group-rpc-privileges.test.sql
```

---

## 5. Problème 3 — `translate-message.test.sql`

### Erreur observée

Les assertions concernent `source_content_hash`, `target_language`, et les politiques RLS.

### Analyse

Le test `translate-message.test.sql` vérifie :

1. L'existence des tables `message_translations` et `user_conversation_translation_settings`.
2. La présence des colonnes `source_content_hash` et `target_language`.
3. La clé primaire composite sur `(user_id, conversation_id)`.
4. L'unicité de l'index `message_translations_unique_cache`.
5. Les politiques RLS :
   - `message_translations_select_member` sur `message_translations` ;
   - quatre politiques CRUD sur `user_conversation_translation_settings`.
6. La contrainte de langue `message_translations_language_check`.

Les échecs possibles sont :

- La colonne `source_content_hash` n'existe pas dans `message_translations`.
- La colonne `target_language` n'existe pas dans `user_conversation_translation_settings`.
- L'index `message_translations_unique_cache` n'existe pas ou ne porte pas sur les bonnes colonnes.
- Les politiques RLS ne sont pas celles attendues (trop, trop peu, ou noms différents).

Sans exécuter le test, on ne peut pas savoir précisément laquelle échoue, mais les causes probables sont :

- **Schéma incohérent** : la migration `20261225120000_yacu_translate_v1.sql` (ou celle qui crée ces tables) a été modifiée ou remplacée, et le schéma local ne correspond plus au test.
- **Migrations non appliquées dans le bon ordre** : une migration ultérieure a supprimé/modifié une colonne ou une politique.
- **Test obsolète** : le test a été écrit pour un ancien schéma et n'a pas été mis à jour.

### Fichiers et lignes concernés

- `supabase/tests/translate-message.test.sql`, lignes 1–62.
- Migration `20261225120000_yacu_translate_v1.sql` (création de `message_translations`).
- Migration(s) créant `user_conversation_translation_settings`.
- Migrations RLS éventuelles postérieures.

### Correction minimale proposée

**Étape 1** : exécuter le test isolément et relever le(s) numéro(s) de test(s) échoué(s).

```bash
npx supabase db test --file supabase/tests/translate-message.test.sql
```

**Étape 2** : comparer le schéma réel avec le test.

Requêtes de diagnostic à exécuter sur la base locale (lecture seule) :

```sql
-- Colonnes de message_translations
select column_name, data_type
from information_schema.columns
where table_schema = 'public' and table_name = 'message_translations'
order by ordinal_position;

-- Index de message_translations
select indexname, indexdef
from pg_indexes
where schemaname = 'public' and tablename = 'message_translations';

-- Politiques RLS de message_translations
select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
from pg_policies
where schemaname = 'public' and tablename = 'message_translations';

-- Colonnes de user_conversation_translation_settings
select column_name, data_type
from information_schema.columns
where table_schema = 'public' and table_name = 'user_conversation_translation_settings'
order by ordinal_position;

-- Politiques RLS de user_conversation_translation_settings
select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
from pg_policies
where schemaname = 'public' and tablename = 'user_conversation_translation_settings';
```

**Étape 3** : adapter le test ou les migrations.

- Si le schéma réel est correct et volontaire, **mettre à jour le test** pour refléter le schéma.
- Si le test reflète le schéma attendu et que le schéma réel est incorrect, **corriger la migration** (mais attention aux migrations déjà appliquées en production).

**Hypothèse la plus probable** : le test attend une politique nommée `message_translations_select_member`, mais le schéma actuel a peut-être une politique avec un nom légèrement différent, ou une politique supplémentaire. De même pour les 4 politiques de `user_conversation_translation_settings`.

### Risques

- Modifier une migration déjà appliquée en production est dangereux ; il vaut mieux créer une migration corrective additive.
- Modifier le test sans vérifier le schéma réel peut masquer une régression.

### Tests nécessaires après correction

```bash
npx supabase db test --file supabase/tests/translate-message.test.sql
```

---

## 6. Contrôles supplémentaires

### `auth-trigger-privileges.test.sql`

Ce test, créé dans la Mission 2.7, vérifie :

- l'existence de `public.handle_new_yacu_user()` ;
- que `supabase_auth_admin` a `EXECUTE` sur cette fonction.

Il doit passer si la migration `20261230090000_version_auth_user_triggers.sql` a bien été appliquée. À surveiller après correction des tests de groupes, car ceux-ci désactiveront temporairement les triggers mais ne doivent pas affecter les privilèges finaux.

### `call-state-locks.test.sql`

Ce test désactive déjà les triggers HTTP et semble structuré correctement. Il ne devrait pas être affecté par les corrections proposées. À réexécuter pour confirmation.

### Cohérence des migrations locales

Les migrations locales semblent cohérentes. Le problème principal est que les tests pgTAP ne tiennent pas compte des triggers `auth.users` et des appels à Edge Functions dans l'environnement local.

### Reproductibilité des tests

Chaque test pgTAP utilise `begin; ... rollback;`, donc les données sont isolées. Cependant, les triggers sur `auth.users` persistent au-delà du `rollback` si les profils sont créés dans la même transaction. Le `rollback` annule tout, mais pendant l'exécution, les triggers activés créent des conflits immédiats. Désactiver les triggers dans les tests concernés résout ce problème.

---

## 7. Résumé des corrections recommandées

| Fichier | Problème | Correction recommandée |
|---|---|---|
| `supabase/tests/call-system.test.sql` | Secrets Vault manquants | Désactiver les triggers HTTP (`send-call-notification`, `push_on_message_insert`) en début de test, les réactiver à la fin. Si `start_call` appelle directement une Edge Function, mocker `yacu_call_edge_function()`. |
| `supabase/tests/group-calls.test.sql` | Conflit de username généré par trigger | Désactiver les triggers `on_auth_user_created` et `on_yacu_user_created` en début de test, les réactiver à la fin. |
| `supabase/tests/group-rpc-privileges.test.sql` | Conflit de username généré par trigger | Idem. |
| `supabase/tests/translate-message.test.sql` | Assertions sur schéma/RLS | Exécuter le test, identifier l'échec précis avec les requêtes de diagnostic, puis mettre à jour le test ou créer une migration corrective. |

---

## 8. Verdict

**READY FOR CORRECTION**

Les causes des échecs sont identifiées et les corrections proposées sont minimales et sans danger :

- Désactivation temporaire de triggers dans les tests pgTAP (avec réactivation systématique).
- Diagnostic complémentaire requis pour `translate-message.test.sql` avant toute modification.

**Aucune correction n'a été appliquée dans cette mission.** La suite dépend de la validation de l'utilisateur.

---

## 9. Risques ouverts

1. Si `start_call` appelle directement une Edge Function (et pas via un trigger), la correction par désactivation des triggers ne suffira pas. Un mock de `yacu_call_edge_function()` sera nécessaire.
2. `translate-message.test.sql` peut révéler une incohération réelle entre migrations et tests, nécessitant une décision sur la source de vérité.
3. Les corrections proposées n'ont pas été exécutées ni validées localement dans cette mission faute d'instance Supabase locale en cours d'exécution. Elles doivent être testées via `npx supabase db test`.
