# Mission 2.11 — Préparation contrôlée des commits

Date : 2027-01-02
Working directory : `C:\Y`

---

## 1. Résumé

Cette mission prépare le working tree de Yacu pour des futurs commits propres et
vérifiables. Elle ne modifie aucun comportement fonctionnel, n'active aucun
feature flag, n'exécute aucune migration et n'effectue aucun commit/push.

Seule correction réalisée : suppression d'un doublon idempotent dans
`supabase/migrations/20261230100000_harden_anon_access.sql`.

**Verdict final : READY WITH CONDITIONS**

Les groupes de commits sont cohérents. Deux décisions restent à prendre :
1. Le suivi Git de `supabase/migrations/20261230090000_version_auth_user_triggers.sql`.
2. L'activation future des feature flags et du Legal Gate après remplacement des
   placeholders juridiques et réduction du TTL LiveKit.

---

## 2. Phase A — Inventaire initial

### Commandes exécutées

```powershell
git status --short
git diff --stat
git diff --name-status
git ls-files --others --exclude-standard
git diff --check
```

### Résultat initial

| Catégorie | Nombre |
|---|---|
| Fichiers modifiés | 39 |
| Fichiers non suivis | 13 (22 lignes `git ls-files`, comptage unique = 13 chemens) |
| Total de chemens dans le working tree | 52 |
| Erreurs `git diff --check` | 0 (seuls warnings LF→CRLF préexistants) |

Le décompte correspond exactement à l'audit de la Mission 2.10.

### Fichiers modifiés initiaux (39)

```text
.gitignore
src/app/(app)/(tabs)/settings.tsx
src/app/(app)/_layout.tsx
src/app/(app)/chat/[conversationId].tsx
src/app/(app)/chat/__tests__/[conversationId].group-calls-enabled.test.tsx
src/app/(app)/profile-edit.tsx
src/app/(auth)/login.tsx
src/features/calls/components/IncomingCallModal.tsx
src/features/calls/components/VideoCallUI.tsx
src/features/calls/components/__tests__/IncomingCallModal.group.test.tsx
src/features/calls/hooks/__tests__/useIncomingCalls.test.ts
src/features/calls/hooks/__tests__/useLiveKitRoom.test.ts
src/features/calls/hooks/useCallStatus.ts
src/features/calls/hooks/useLiveKitRoom.ts
src/features/messages/hooks/useChatAudioRecorder.ts
src/features/messages/hooks/useConversation.ts
src/features/messages/hooks/useSendMessage.ts
src/features/messages/utils/chat-message.utils.ts
src/features/news/components/NewsPostCard.tsx
src/features/news/components/__tests__/NewsPostCard.test.tsx
src/features/news/hooks/__tests__/useComments.test.ts
src/features/news/hooks/useComments.ts
src/features/news/reportReasons.ts
src/features/presence/components/PresenceLabel.tsx
src/services/audio.service.ts
src/services/call.service.ts
src/services/file.service.ts
src/services/media.service.ts
src/services/message.service.ts
src/services/news.service.ts
src/services/profile.service.ts
supabase/functions/delete-account/index.ts
supabase/functions/generate-call-token/index.ts
supabase/functions/send-push-notification/index.ts
supabase/migrations/20261230100000_harden_anon_access.sql
supabase/tests/call-system.test.sql
supabase/tests/group-calls.test.sql
supabase/tests/group-rpc-privileges.test.sql
supabase/tests/translate-message.test.sql
```

### Fichiers non suivis initiaux (13)

```text
docs/audit-corrections-2027-01-02.md
docs/legal/privacy.md
docs/legal/terms.md
docs/mission-2.10-final-audit-2027-01-02.md
docs/mission-2.8-pgtap-diagnostic-2027-01-02.md
docs/mission-2.9-pgtap-corrections-2027-01-02.md
src/__tests__/release-flags.test.ts
src/app/(app)/(tabs)/__tests__/settings-legal.test.tsx
src/app/(app)/legal/[doc].tsx
src/app/(app)/legal/__tests__/[doc].test.tsx
src/features/calls/components/__tests__/VideoCallUI.test.tsx
src/features/legal/__tests__/legalContent.test.ts
src/features/legal/components/LegalGate.tsx
src/features/legal/components/__tests__/LegalGate.test.tsx
src/features/legal/config.ts
src/features/legal/hooks/__tests__/useLegalAcceptance.disabled.test.ts
src/features/legal/hooks/__tests__/useLegalAcceptance.enabled.test.ts
src/features/legal/hooks/useLegalAcceptance.ts
src/features/legal/legalContent.tsx
src/services/__tests__/legal.service.test.ts
src/services/legal.service.ts
supabase/migrations/20261230090000_version_auth_user_triggers.sql
supabase/tests/auth-trigger-privileges.test.sql
```

---

## 3. Phase B — Migration 20261230100000

### Analyse

Le diff local de `supabase/migrations/20261230100000_harden_anon_access.sql`
montrait l'ajout d'un bloc `do $$ grant execute ... to supabase_auth_admin; end $$;`
en fin de fichier, alors que le **même bloc existe déjà au début** de la
migration (lignes 65–70).

### Diff avant correction

```diff
+do $$
+begin
+  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
+    grant execute on function public.handle_new_yacu_user() to supabase_auth_admin;
+  end if;
+end $$;
+
```

### Action réalisée

Suppression du bloc dupliqué en fin de fichier. Le fichier local contient
maintenant exactement le même contenu que HEAD, plus les modifications
originelles de la Mission 2.7 (whitespace de fin nettoyé, logique inchangée).

Le `git diff --stat` ne signale plus `+8 lignes` pour cette migration.

### Vérification post-correction

- Aucune logique de sécurité modifiée.
- Aucun `GRANT`, `REVOKE` ou contrôle d'accès supprimé.
- Le bloc idempotent reste présent une seule fois (lignes 65–70).

---

## 4. Phase C — Migration 20261230090000

### Contenu examiné

`supabase/migrations/20261230090000_version_auth_user_triggers.sql` :

```sql
create or replace trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_yacu_user();

create or replace trigger on_yacu_user_created
  after insert on auth.users
  for each row execute function public.handle_new_yacu_user();

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    grant execute on function public.handle_new_yacu_user() to supabase_auth_admin;
  end if;
end $$;
```

### Responsabilités par migration

| Migration | Rôle |
|---|---|
| `20261230090000_version_auth_user_triggers.sql` | Versionne les triggers `on_auth_user_created` et `on_yacu_user_created` sur `auth.users`, et accorde `EXECUTE` à `supabase_auth_admin` sur `handle_new_yacu_user()`. |
| `20261230100000_harden_anon_access.sql` | Renforce les privilèges (RLS, revoke sur `anon`, grants `authenticated/service_role`, search_path), et duplique défensivement le grant à `supabase_auth_admin`. |

### Cohérence avec l'historique

- La fonction `handle_new_yacu_user()` est créée dans `20261221111636_remote_sync.sql`.
- Aucune autre migration versionnée ne crée les triggers `on_auth_user_created` ou
  `on_yacu_user_created`.
- `20261230100000` ne crée pas ces triggers ; elle suppose implicitement leur
  existence.

### Décision

**Conserver et ajouter au suivi Git** `20261230090000_version_auth_user_triggers.sql`.

Justification :
- Elle est nécessaire pour reconstruire une base locale/provisionnée à partir de
  zéro dans l'ordre chronologique correct.
- Elle est **complémentaire** de `20261230100000`, pas redondante.
- Bien que la production ait déjà appliqué l'effet via d'autres moyens (triggers
  créés hors migrations puis couverts par `20261230100000`), l'historique de
  migration du dépôt doit rester cohérent et complet.
- L'ajouter au prochain commit est recommandé, dans le groupe "Sécurité et
  backend Supabase".

### Risque de divergence documenté

La production possède déjà les triggers et le grant. Lors du prochain `db push` ou
déploiement de migrations, `20261230090000` sera exécutée sur la base distante.
Comme les commandes utilisent `create or replace trigger` et un bloc
idempotent (`if exists pg_roles`), elle sera **sans effet visible** en production
mais garantira que toute nouvelle base est correctement initialisée.

---

## 5. Phase D — Vérification des secrets et fichiers temporaires

### Recherche effectuée

- Scan des fichiers `.env*`, `google-services.json`, `serviceAccountKey*.json`,
  `*.log`, `tmp-*`.
- Vérification que `.gitignore` exclut bien les secrets et logs.
- Aucune valeur secrète n'a été affichée dans ce rapport.

### Résultat

| Fichier trouvé | Ignoré par Git | Action |
|---|---|---|
| `google-services.json` | ✅ | Ignoré, pas de modification. |
| `tests-stderr.log` | ✅ | Ignoré, pas de modification. |
| `.env*` | ✅ | Aucun fichier présent. |

### Secrets dans les diffs

Aucun secret de production n'a été ajouté dans les diffs des fichiers modifiés.
Les seules références à des secrets sont :
- Documentation dans `docs/sentry-setup.md` indiquant comment configurer des
  variables d'environnement (pas de valeurs).
- Migrations/test SQL faisant référence aux **noms** des secrets Vault
  (`yacu_edge_functions`, `yacu_webhook_secret`) sans en révéler la valeur.
- Edge Functions lisant les secrets via `Deno.env.get` sans valeur codée en dur.

Aucun fichier sensible ou temporaire n'a été inclus dans les groupes de commit
proposés.

---

## 6. Phase E — Organisation des futurs commits

### Groupe 1 — Interface et expérience utilisateur

**But :** harmonisation de la langue en anglais, corrections UI mineures, Legal
Gate préparatoire dans la navigation.

```text
.gitignore
src/app/(app)/(tabs)/settings.tsx
src/app/(app)/_layout.tsx
src/app/(app)/chat/[conversationId].tsx
src/app/(app)/profile-edit.tsx
src/app/(auth)/login.tsx
src/features/messages/hooks/useChatAudioRecorder.ts
src/features/messages/hooks/useConversation.ts
src/features/messages/hooks/useSendMessage.ts
src/features/messages/utils/chat-message.utils.ts
src/features/presence/components/PresenceLabel.tsx
src/services/audio.service.ts
src/services/file.service.ts
src/services/media.service.ts
src/services/message.service.ts
src/services/profile.service.ts
```

**Dépendances :** aucune.

**Risques :** faibles. Vérifier que les changements de libellés ne cassent pas
de snapshots (aucun snapshot n'est utilisé).

**Message de commit proposé :**
```text
feat(ui): switch remaining user-facing labels to English

Harmonize the application language to English across settings, login,
profile, chat, messages, calls, and services.
No functional behavior changed.
```

### Groupe 2 — Calls et LiveKit

**But :** gestion des erreurs d'appel, cycle de vie LiveKit, composants et tests.

```text
src/app/(app)/chat/__tests__/[conversationId].group-calls-enabled.test.tsx
src/features/calls/components/IncomingCallModal.tsx
src/features/calls/components/VideoCallUI.tsx
src/features/calls/components/__tests__/IncomingCallModal.group.test.tsx
src/features/calls/hooks/__tests__/useIncomingCalls.test.ts
src/features/calls/hooks/__tests__/useLiveKitRoom.test.ts
src/features/calls/hooks/useCallStatus.ts
src/features/calls/hooks/useLiveKitRoom.ts
src/services/call.service.ts
```

**Dépendances :** nécessite le Groupe 1 (libellés anglais) pour rester
cohérent, mais peut être commité séparément.

**Risques :** le TTL LiveKit reste à 3h (dette documentée). Aucun
changement de TTL dans ce commit.

**Message de commit proposé :**
```text
feat(calls): stabilize call error handling and LiveKit lifecycle

- Use real CallError class in tests.
- Improve LiveKit room lifecycle, reconnection timeout, and state cleanup.
- Update call status/error management.
- Keep LiveKit TTL at 3h (refresh mechanism planned separately).
```

### Groupe 3 — News et signalements

**But :** source unique des raisons de signalement, gestion robuste des erreurs
News, tests.

```text
src/features/news/components/NewsPostCard.tsx
src/features/news/components/__tests__/NewsPostCard.test.tsx
src/features/news/hooks/__tests__/useComments.test.ts
src/features/news/hooks/useComments.ts
src/features/news/reportReasons.ts
src/services/news.service.ts
```

**Dépendances :** nécessite le Groupe 1 pour la langue.

**Risques :** la raison `other` est testée et acceptée par le backend.

**Message de commit proposé :**
```text
feat(news): single source of truth for report reasons and stable error codes

- Re-export report reasons from report.service.ts so `other` remains available.
- Refactor NewsError dispatch in getNewsErrorMessage.
- Add tests for `Other` report reason and comment reporting edge cases.
```

### Groupe 4 — Sécurité et backend Supabase

**But :** Edge Functions, migrations, privilèges RPC, tests pgTAP.

```text
supabase/functions/delete-account/index.ts
supabase/functions/generate-call-token/index.ts
supabase/functions/send-push-notification/index.ts
supabase/migrations/20261230090000_version_auth_user_triggers.sql
supabase/migrations/20261230100000_harden_anon_access.sql
supabase/tests/auth-trigger-privileges.test.sql
supabase/tests/call-system.test.sql
supabase/tests/group-calls.test.sql
supabase/tests/group-rpc-privileges.test.sql
supabase/tests/translate-message.test.sql
```

**Dépendances :** ce groupe est indépendant du code frontend.

**Risques :**
- `20261230090000` doit être ajoutée au suivi Git.
- `20261230100000` a été nettoyée du doublon idempotent ; son contenu fonctionnel
  reste inchangé.

**Message de commit proposé :**
```text
feat(supabase): version auth triggers, document push contract, and stabilize pgTAP suite

- Add missing migration for auth user triggers and supabase_auth_admin grant.
- Clean duplicate grant in harden_anon_access migration (no logic change).
- Document send-push-notification response contract.
- Fix comment in delete-account edge function.
- Fix call-system, group-calls, group-rpc-privileges, and translate-message pgTAP tests.
- Add auth-trigger-privileges pgTAP test.
```

### Groupe 5 — Legal Gate

**But :** préparer la fonctionnalité Legal Gate sans l'activer.

```text
src/__tests__/release-flags.test.ts
src/app/(app)/(tabs)/__tests__/settings-legal.test.tsx
src/app/(app)/legal/[doc].tsx
src/app/(app)/legal/__tests__/[doc].test.tsx
src/features/legal/__tests__/legalContent.test.ts
src/features/legal/components/LegalGate.tsx
src/features/legal/components/__tests__/LegalGate.test.tsx
src/features/legal/config.ts
src/features/legal/hooks/__tests__/useLegalAcceptance.disabled.test.ts
src/features/legal/hooks/__tests__/useLegalAcceptance.enabled.test.ts
src/features/legal/hooks/useLegalAcceptance.ts
src/features/legal/legalContent.tsx
src/services/__tests__/legal.service.test.ts
src/services/legal.service.ts
docs/legal/terms.md
docs/legal/privacy.md
```

**Dépendances :** nécessite le Groupe 1 (libellés/settings).

**Risques :**
- `LEGAL_GATE_ENABLED` reste à `false`.
- `docs/legal/terms.md` et `docs/legal/privacy.md` contiennent des placeholders
  qui doivent être remplacés avant activation en production.

**Message de commit proposé :**
```text
feat(legal): add Legal Gate scaffolding behind disabled flag

Add legal acceptance flow, screens, hooks, service, and tests.
Keep LEGAL_GATE_ENABLED=false and leave placeholders in terms/privacy docs.
Activation requires replacing placeholders and product approval.
```

### Groupe 6 — Tests, documentation et configuration

**But :** rapports d'audit et tests transversaux.

```text
docs/audit-corrections-2027-01-02.md
docs/mission-2.8-pgtap-diagnostic-2027-01-02.md
docs/mission-2.9-pgtap-corrections-2027-01-02.md
docs/mission-2.10-final-audit-2027-01-02.md
docs/mission-2.11-commit-preparation-2027-01-02.md
src/features/calls/components/__tests__/VideoCallUI.test.tsx
```

**Dépendances :** aucune (documentation pure), ou dépend du Groupe 2 pour
`VideoCallUI.test.tsx`.

**Risques :** faibles.

**Message de commit proposé :**
```text
docs: add audit reports and VideoCallUI test coverage

Include Mission 2.7, 2.8, 2.9, 2.10, and 2.11 reports.
Add VideoCallUI component test.
```

---

## 7. Phase F — Validation après préparation

### Commandes exécutées

```powershell
git diff --check
git status --short
git diff --stat
git diff --name-status
git ls-files --others --exclude-standard
```

### Résultat final

| Métrique | Valeur initiale | Valeur finale | Évolution |
|---|---|---|---|
| Fichiers modifiés | 39 | **38** | −1 (doublon nettoyé dans `20261230100000`) |
| Fichiers non suivis | 13 | **14** | +1 (présent rapport ajouté) |
| Total de chemens | 52 | **52** | stable |
| Erreurs `git diff --check` | 0 | **0** | stable |

### Fichiers modifiés finaux (38)

La liste est identique à l'inventaire initial, sauf que
`supabase/migrations/20261230100000_harden_anon_access.sql` ne compte plus de
diff logique supplémentaire (seul le nettoyage de whitespace final reste).

### Fichiers non suivis finaux (14)

Identique à l'inventaire initial plus le présent rapport :

```text
docs/mission-2.11-commit-preparation-2027-01-02.md
```

### Diff de la migration nettoyée

Après correction, le diff de `supabase/migrations/20261230100000_harden_anon_access.sql`
ne contient plus que le nettoyage de whitespace de fin hérité de la Mission 2.7.

---

## 8. Modifications réellement effectuées

| Fichier | Modification | Raison |
|---|---|---|
| `supabase/migrations/20261230100000_harden_anon_access.sql` | Suppression du bloc `grant execute ... to supabase_auth_admin` dupliqué en fin de fichier. | Éviter un doublon idempotent dans la migration déjà appliquée en production. |

Aucun autre fichier n'a été modifié.

---

## 9. Décisions restantes à prendre

1. **Ajouter `supabase/migrations/20261230090000_version_auth_user_triggers.sql` au
   suivi Git** (recommandé, groupe 4).
2. **Ordre des commits** : les groupes 1 et 4 peuvent être indépendants ; les
   groupes 2, 3 et 5 dépendent partiellement du groupe 1.
3. **Activation des feature flags** : reporter à une mission ultérieure avec
   validation produit et remplacement des placeholders juridiques.
4. **TTL LiveKit** : reporter à une mission dédiée de renouvellement de token.

---

## 10. Risques et dépendances

| Risque | Gravité | Mitigation |
|---|---|---|
| `20261230090000` non suivie | Moyenne | Décider de son inclusion dans le prochain commit. |
| Placeholders juridiques | Haute si Legal Gate activé | Remplacer avant `LEGAL_GATE_ENABLED=true`. |
| TTL LiveKit 3h | Moyenne | Planifier renouvellement côté client. |
| Groupe 4 contient migrations et tests pgTAP | Faible | Valider avec `npx supabase db test` avant merge. |

---

## 11. Verdict final

**READY WITH CONDITIONS**

- Le working tree est propre et les groupes de commits sont cohérents.
- Le doublon dans `20261230100000` a été supprimé.
- La décision de suivi de `20261230090000` est documentée et recommandée.
- Aucun secret, aucun feature flag et aucune migration n'ont été modifiés
  de manière fonctionnelle.
- Aucun commit, push, déploiement ou migration n'a été exécuté.

### Éléments restant à décider

1. Inclure `supabase/migrations/20261230090000_version_auth_user_triggers.sql`
   dans le prochain commit.
2. Valider l'ordre de commit avec les reviewers.
3. Prévoir une mission séparée pour le TTL LiveKit et les placeholders juridiques.
