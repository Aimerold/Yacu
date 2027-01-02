# Mission 2.9 — Corrections ciblées des tests pgTAP

Date : 2027-01-02
Working directory : `C:\Y`

---

## 1. Résumé

Cette mission corrige les quatre fichiers de tests pgTAP en échec identifiés lors
de la Mission 2.8, sans toucher à la production, sans commit/push/déploiement, et
sans modifier les migrations déjà validées.

| Problème | Fichier corrigé | Cause principale |
|---|---|---|
| C1 | `supabase/tests/call-system.test.sql` | Dépendance aux secrets Vault via le trigger HTTP `send-call-notification`. |
| C2 | `supabase/tests/group-calls.test.sql` | Collision de usernames générés par `handle_new_yacu_user()` (préfixe d'ID commun). |
| C3 | `supabase/tests/group-rpc-privileges.test.sql` | Même collision de usernames. |
| C4 | `supabase/tests/translate-message.test.sql` | Assertions pgTAP incompatibles avec la version locale (3 vs 4 args) et noms de politiques obsolètes. |

Tous les fichiers corrigés passent désormais individuellement (ou en groupe cible)
et la suite complète `npx supabase db test` est **PASS**.

---

## 2. Fichiers modifiés

- `supabase/tests/call-system.test.sql`
- `supabase/tests/group-calls.test.sql`
- `supabase/tests/group-rpc-privileges.test.sql`
- `supabase/tests/translate-message.test.sql`

Aucune migration, aucune fonction de production, aucun secret et aucune donnée
utilisateur n'ont été modifiés.

---

## 3. Détails des corrections

### C1 — `call-system.test.sql`

#### Problème

`start_call` insère une ligne dans `public.calls`, ce qui déclenche le trigger
`send-call-notification`. Ce trigger appelle `public.yacu_call_edge_function()`,
qui lit les secrets Vault `yacu_edge_functions` et `yacu_webhook_secret`. En
local ces secrets n'existent pas, d'où l'erreur :

```text
Secrets Vault manquants : yacu_edge_functions ou yacu_webhook_secret
```

#### Correction

On applique le même mécanisme de neutralisation que dans
`call-state-locks.test.sql` :

```sql
alter table public.calls disable trigger "send-call-notification";
alter table public.messages disable trigger "push_on_message_insert";
```

ajouté après les fixtures, et réactivé en fin de transaction :

```sql
alter table public.calls enable trigger "send-call-notification";
alter table public.messages enable trigger "push_on_message_insert";
```

Cela isole le test de la logique SQL (state machine, permissions, transitions,
call_log) sans effectuer d'appel Edge Function réel et sans nécessiter de
secrets.

#### Autres ajustements nécessaires découvert après neutralisation

La levée du blocage a révélé des fixtures incohérentes avec le trigger de
sécurité `check_private_call_allowed_trigger` (créé dans
`20261221000000_secure_private_calls.sql`) : ce trigger exige que l'appelant et
le destinataire soient tous deux membres de la conversation.

1. **Test G — Destinataire occupé** : l'appel de référence était inséré dans
   `ffffffff-...` (membres 2222 et 3333) mais avec le destinataire 6666. On a
   ajouté une conversation `77777777-...` entre 2222 et 6666, et on y a inséré
   l'appel de référence.

2. **Test H — Appel audio busy** : l'appel de référence était inséré dans
   `ffffffff-...` avec le destinataire 5555 qui n'en est pas membre. On a ajouté
   une conversation `88888888-...` entre 2222 et 5555, et on y a inséré l'appel
   de référence.

3. **Test I.1 — FOR UPDATE** : la requête utilisait une chaîne d'identité
   d'arguments erronée (`... default NULL::text`) pour `end_call`. PostgreSQL
   expose cette valeur par défaut dans `pg_get_function_arguments()` mais pas
   dans `pg_get_function_identity_arguments()`. On a corrigé la chaîne de
   comparaison.

4. **Plan de tests** : le fichier contenait 40 assertions pgTAP mais
   déclarait `plan(38)`. Le plan a été corrigé en `plan(40)`.

### C2 — `group-calls.test.sql`

#### Problème

Les 16 utilisateurs de fixture avaient tous un ID commençant par
`71000000-...`. Le trigger `handle_new_yacu_user()` génère le username par
priorité :

```sql
COALESCE(
  NEW.raw_user_meta_data ->> 'username',
  'user_' || substr(NEW.id::text, 1, 8)
)
```

Sans `raw_user_meta_data ->> 'username'`, tous les utilisateurs se voyaient
attribuer `user_71000000`, violant `profiles_username_lower_unique`.

#### Correction

Fournir un `raw_user_meta_data` explicite et unique pour chaque utilisateur :

```sql
jsonb_build_object(
  'username', format('group_call_user_%s', user_no),
  'display_name', format('Group Call User %s', user_no)
)
```

Les triggers Auth restent **actifs** ; la solution passe par des fixtures
uniques et déterministes, conformément aux impératifs de la mission.

#### Désactivation des triggers HTTP

`start_group_call` insère également dans `public.calls`, donc le trigger
`send-call-notification` déclencherait le même appel Vault. On a désactivé les
triggers HTTP de la même manière que dans `call-system.test.sql`, avec
réactivation en fin de transaction.

### C3 — `group-rpc-privileges.test.sql`

#### Problème

Même cause que C2 : les deux utilisateurs `80000000-0001` et `80000000-0002`
obtenaient tous deux le username auto-généré `user_80000000`.

#### Correction

Fournir un `raw_user_meta_data` explicite pour chaque utilisateur :

```sql
jsonb_build_object('username', 'group_admin', 'display_name', 'Group Admin')
jsonb_build_object('username', 'group_member', 'display_name', 'Group Member')
```

Toutes les assertions de sécurité sur les RPC de groupes sont conservées.

### C4 — `translate-message.test.sql`

#### Problème 1 — `has_column` 3 arguments

La version locale de pgTAP ne dispose visiblement pas (ou ne résout pas) de la
signature 3 arguments pour `has_column`. Le passage à 4 arguments avec
description permet d'utiliser la variante qui prend le schéma en premier
argument.

Avant :

```sql
select has_column('public', 'message_translations', 'source_content_hash');
select has_column('public', 'user_conversation_translation_settings', 'target_language');
```

Après :

```sql
select has_column(
  'public', 'message_translations', 'source_content_hash',
  'message_translations.source_content_hash existe'
);
select has_column(
  'public', 'user_conversation_translation_settings', 'target_language',
  'user_conversation_translation_settings.target_language existe'
);
```

#### Problème 2 — Noms des politiques RLS

La migration `20261225120000_yacu_translate_v1.sql` a créé les politiques avec
les noms suivants :

- `translation_settings_select_own_member`
- `translation_settings_insert_own_member`
- `translation_settings_update_own_member`
- `translation_settings_delete_own_member`

Le test attendait d'anciens noms (`user_conversation_translation_settings_*_own`).
La source de vérité étant la migration, on a mis à jour le test.

Avant :

```sql
ARRAY[
  'user_conversation_translation_settings_select_own',
  'user_conversation_translation_settings_insert_own',
  'user_conversation_translation_settings_update_own',
  'user_conversation_translation_settings_delete_own'
]
```

Après :

```sql
ARRAY[
  'translation_settings_select_own_member',
  'translation_settings_insert_own_member',
  'translation_settings_update_own_member',
  'translation_settings_delete_own_member'
]
```

Aucune migration corrective n'a été créée car le schéma est correct.

---

## 4. Validation

### Commandes exécutées

| Commande | Résultat |
|---|---|
| `npx supabase db test supabase/tests/call-system.test.sql supabase/tests/group-calls.test.sql supabase/tests/group-rpc-privileges.test.sql supabase/tests/translate-message.test.sql` | ✅ PASS — 121 tests |
| `npx supabase db test` | ✅ PASS — 134 tests (6 fichiers) |
| `npx supabase db test` (2e exécution complète) | ✅ PASS — 134 tests |
| `npx tsc --noEmit` | ✅ 0 erreur |
| `npx expo lint` | ✅ 0 erreur |
| `npx jest --ci --runInBand` | ✅ 63 suites passées, 1 sautée, 581 tests passés |
| `git diff --check` | ✅ 0 erreur (seuls des warnings LF→CRLF préexistants) |

### Note sur l'exécution individuelle

La CLI Supabase locale (v3.6.0) met en cache l'extension pgTAP entre deux
exécutions unitaires. Après un premier test individuel réussi, les suivants
échouent avec :

```text
failed to enable pgTAP: ERROR: duplicate key value violates unique constraint "pg_extension_name_index"
```

C'est un comportement transitoire de l'outil, pas une erreur des tests. Pour
cette raison, la validation individuelle a été effectuée en une seule commande
regroupant les quatre fichiers ciblés, ce qui est équivalent à les exécuter
tous dans la même session pgTAP.

### Résultats avant / après

| Fichier | Avant Mission 2.9 | Après Mission 2.9 |
|---|---|---|
| `call-system.test.sql` | 27/38 échoués (échec Vault à partir du test 8) | ✅ 40/40 passés |
| `group-calls.test.sql` | 37/37 échoués (collision username) | ✅ 37/37 passés |
| `group-rpc-privileges.test.sql` | 4/35 échoués (collision username, test interrompu) | ✅ 35/35 passés |
| `translate-message.test.sql` | 3/9 échoués (has_column + noms de politiques) | ✅ 9/9 passés |
| `auth-trigger-privileges.test.sql` | ✅ passait | ✅ passe toujours |
| `call-state-locks.test.sql` | ✅ passait | ✅ passe toujours |

### Vérifications complémentaires

- Les triggers Auth (`on_auth_user_created`, `on_yacu_user_created`) n'ont pas
  été désactivés.
- Les triggers HTTP sont réactivés à la fin de chaque test qui les désactive.
- Aucune assertion de sécurité n'a été supprimée ou affaiblie.
- Aucune migration distante n'a été appliquée.
- Aucun secret de production n'a été utilisé.

---

## 5. État Git final

Fichiers modifiés dans cette mission (4 tests pgTAP) :

```text
 M supabase/tests/call-system.test.sql
 M supabase/tests/group-calls.test.sql
 M supabase/tests/group-rpc-privileges.test.sql
 M supabase/tests/translate-message.test.sql
```

Fichiers créés dans cette mission :

```text
?? docs/mission-2.9-pgtap-corrections-2027-01-02.md
```

Le reste du working tree contient les modifications des missions précédentes
(2.7 et antérieures). Le nombre total de chemens reste inchangé par rapport à
la fin de la Mission 2.7, hormis l'ajout du présent rapport.

Aucun commit, push ou déploiement n'a été effectué.

---

## 6. Verdict

**PASS**

- Tous les tests pgTAP corrigés passent.
- La suite pgTAP complète passe.
- TypeScript, lint et Jest restent verts.
- Aucune régression de sécurité.
- Aucun impact sur la production.

---

## 7. Risques résiduels / points de vigilance

1. **CLI pgTAP en cache** : le phénomène d'extension pgTAP déjà installée peut
   fausser l'exécution unitaire des tests dans l'ordre. Une mise à jour de la CLI
   Supabase (v3.8.0 disponible) pourrait le résoudre.
2. **Triggers HTTP neutralisés** : les tests `call-system` et `group-calls`
   désactivent temporairement les notifications push/appel. C'est intentionnel
   et local ; cela ne change pas la logique des triggers eux-mêmes.
3. **`handle_new_yacu_user()`** : les tests de groupe continuent de tester
   indirectement le trigger via les métadonnées fournies ; le trigger reste
   actif et fonctionnel.
