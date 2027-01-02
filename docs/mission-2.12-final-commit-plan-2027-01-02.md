# Mission 2.12 — Validation finale des groupes et commits contrôlés

Date : 2027-01-02
Working directory : `C:\Y`
Branche : `Yacu`

---

## 1. Résumé exécutif

Cette mission valide la préparation Git de Yacu après les Missions 2.10 et 2.11.
Elle confirme les six groupes de commits, leurs chemins exacts, leurs dépendances
et l'ordre optimal. Aucun commit n'est réalisé.

**Verdict final : READY WITH CONDITIONS**

Tous les groupes sont cohérents et les commandes de commit sont préparées. La
condition restante concerne la décision de suivi de
`supabase/migrations/20261230090000_version_auth_user_triggers.sql`, qui est
recommandée mais non obligatoire au regard de la production.

---

## 2. État initial du dépôt

### Commandes exécutées

```powershell
git status --short
git branch --show-current
git log -5 --oneline
git diff --stat
git diff --name-status
git ls-files --others --exclude-standard
git diff --check
```

### Résultats

- Branche : `Yacu`
- `git log -5 --oneline` :
  - `9869ce7 harden_anon_access`
  - `b2f50f4 Stop tracking local call log`
  - `712e4c7 Remove stray migration copy and ignore local logs`
  - `4eba432 Add legal acceptance tracking`
  - `e1851de Add cleanup-post-images edge function`
- Fichiers modifiés : **38**
- Fichiers non suivis : **14**
- Total de chemens : **52**
- `git diff --check` : **0 erreur** (warnings LF→CRLF préexistants)

### Remarque

Le working tree correspond exactement à l'état attendu après la Mission 2.11.
Aucun commit inattendu n'a été ajouté, aucun fichier n'a disparu, aucun fichier
secret ou temporaire n'est destiné à être commité (`.env`, `google-services.json`,
`tests-stderr.log` sont ignorés).

---

## 3. Analyse des six groupes

### Groupe 1 — UI/UX (langue anglaise et cohérence)

**Objectif :** harmoniser l'interface en anglais et nettoyer la configuration.

**Chemins retenus :**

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

**Justification :**

- `src/app/(app)/(tabs)/settings.tsx` : ajoute des entrées pour la suppression de
  compte et la gestion des documents légaux.
- `src/app/(app)/_layout.tsx` : intègre `LegalGate` (composant inerte car
  `LEGAL_GATE_ENABLED=false`).
- `src/app/(app)/chat/[conversationId].tsx` : ajoute les boutons d'appel audio et
  vidéo ainsi que les appels de groupe (derrière `GROUP_CALLS_ENABLED`).
- `src/app/(app)/profile-edit.tsx` : libellés en anglais.
- `src/app/(auth)/login.tsx` : libellés d'erreur en anglais.
- `src/services/{audio,file,media,message,profile}.service.ts` : classes d'erreur
  métier et messages anglais.
- `src/features/messages/**` et `src/features/presence/**` : libellés et gestion
  d'erreur en anglais.
- `.gitignore` : ignore `tests-stderr.log` et `call-log.*`.

**Dépendances :** aucune (groupe racine).

---

### Groupe 2 — Calls & LiveKit

**Objectif :** stabiliser les appels privés/groupes, les erreurs et le cycle de
vie LiveKit.

**Chemins retenus :**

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

**Justification :**

- `src/services/call.service.ts` : introduit `CallError`, corrige les messages
  d'erreur anglais, supporte les appels de groupe.
- `src/features/calls/components/*` : composants d'appel entrants/sortants en
  anglais.
- `src/features/calls/hooks/*` : cycle de vie LiveKit, gestion des états, tests.
- `src/app/(app)/chat/__tests__/[conversationId].group-calls-enabled.test.tsx`
  : test de groupe avec mock `CallError` corrigé.

**Dépendances :** dépend partiellement du Groupe 1 car `chat/[conversationId].tsx`
(ajout des boutons d'appel) est dans le Groupe 1, mais le code d'appel lui-même
est isolé. L'ordre recommandé place le Groupe 2 après le Groupe 1 pour que
l'interface et les services partagés soient stabilisés.

**Note TTL :** le TTL LiveKit reste à 3h. Aucune modification n'est apportée dans
 cette mission.

---

### Groupe 3 — News & signalements

**Objectif :** source unique des raisons de signalement et gestion robuste des
erreurs News.

**Chemins retenus :**

```text
src/features/news/components/NewsPostCard.tsx
src/features/news/components/__tests__/NewsPostCard.test.tsx
src/features/news/hooks/__tests__/useComments.test.ts
src/features/news/hooks/useComments.ts
src/features/news/reportReasons.ts
src/services/news.service.ts
```

**Justification :**

- `src/services/news.service.ts` : `NewsError`, refactor de
  `getNewsErrorMessage`/`getNewsErrorCode`, messages anglais.
- `src/features/news/reportReasons.ts` : re-exporte `REPORT_REASONS` depuis
  `src/services/report.service.ts`.
- `src/features/news/components/NewsPostCard.tsx` : affiche `Other` et envoie
  `other`.
- `src/features/news/components/__tests__/NewsPostCard.test.tsx` : tests pour
  `Other`.
- `src/features/news/hooks/useComments.ts` et son test : gestion des erreurs de
  commentaires.

**Dépendances :** dépend du Groupe 1 (libellés anglais).

---

### Groupe 4 — Sécurité & backend Supabase

**Objectif :** corrections backend, migrations, privilèges, Edge Functions et
pgTAP.

**Chemins retenus :**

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

**Justification :**

- `supabase/migrations/20261230090000_version_auth_user_triggers.sql` :
  versionne les triggers Auth et le grant `supabase_auth_admin`. À ajouter au
  suivi Git.
- `supabase/migrations/20261230100000_harden_anon_access.sql` : diff restant
  limité au nettoyage de whitespace final après suppression du doublon en Mission
  2.11.
- `supabase/functions/delete-account/index.ts` : commentaire corrigé, nettoyage
  whitespace.
- `supabase/functions/generate-call-token/index.ts` : séparation clé anon /
  service, messages anglais, TTL 3h documenté.
- `supabase/functions/send-push-notification/index.ts` : contrat de réponse
  documenté.
- `supabase/tests/*` : suite pgTAP stabilisée.

**Dépendances :** indépendant du frontend. Peut être commité en premier.

**Décision sur la migration `20261230090000` :** **ajouter au suivi Git**. Elle
est nécessaire pour reconstruire une base locale cohérente. La production
possède déjà les triggers et le grant via d'autres moyens, donc cette migration
sera sans effet visible en production mais garantit l'intégrité de l'historique.

---

### Groupe 5 — Legal Gate

**Objectif :** infrastructure juridique conditionnelle, sans activation.

**Chemins retenus :**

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

**Justification :**

- `src/features/legal/config.ts` : `LEGAL_GATE_ENABLED = false`.
- `src/features/legal/**` : composants, hooks, service, tests.
- `src/app/(app)/legal/**` : route des documents légaux.
- `src/app/(app)/(tabs)/__tests__/settings-legal.test.tsx` : test de l'entrée
  légale dans les paramètres.
- `src/__tests__/release-flags.test.ts` : vérifie que les flags restent
  désactivés.
- `docs/legal/terms.md` et `docs/legal/privacy.md` : placeholders clairement
  identifiés.

**Dépendances :** dépend du Groupe 1 (settings, _layout) et du Groupe 4 si on
considère le backend lié à l'acceptation (mais pas de dépendance stricte). L'ordre
recommandé le place après le Groupe 4.

---

### Groupe 6 — Documentation et tests transversaux

**Objectif :** rapports d'audit et tests transversaux non couverts par les autres
 groupes.

**Chemins retenus :**

```text
docs/audit-corrections-2027-01-02.md
docs/mission-2.10-final-audit-2027-01-02.md
docs/mission-2.11-commit-preparation-2027-01-02.md
docs/mission-2.8-pgtap-diagnostic-2027-01-02.md
docs/mission-2.9-pgtap-corrections-2027-01-02.md
src/features/calls/components/__tests__/VideoCallUI.test.tsx
```

**Justification :**

- Les rapports documentent les Missions 2.7 à 2.11.
- `src/features/calls/components/__tests__/VideoCallUI.test.tsx` : test isolé de
  `VideoCallUI`.

**Dépendances :** aucune (rapports). Le test VideoCallUI dépend logiquement du
Groupe 2 mais est un fichier de test qui peut être commité avec la documentation
sans risque fonctionnel.

---

## 4. Matrice des dépendances entre groupes

| Dépendance | Source | Cible | Nature |
|---|---|---|---|
| Groupe 2 → Groupe 1 | calls | ui | `chat/[conversationId].tsx` ajoute les boutons d'appel. Les libellés partagés sont en anglais. |
| Groupe 3 → Groupe 1 | news | ui | Libellés News en anglais. |
| Groupe 5 → Groupe 1 | legal | ui | `settings.tsx`, `_layout.tsx` intègrent LegalGate. |
| Groupe 2 → Groupe 4 | calls | supabase | Les appels s'appuient sur les fonctions/migrations backend. |
| Groupe 6 → Groupe 2 | docs/tests | calls | `VideoCallUI.test.tsx` teste un composant du Groupe 2. |

### Remarque sur `src/app/(app)/chat/[conversationId].tsx`

Ce fichier est classé dans le Groupe 1 car son diff principal concerne l'ajout
des boutons d'appel audio/vidéo et de groupe (UI). Il est cependant lié au
Groupe 2 car il consomme `GROUP_CALLS_ENABLED`. L'ordre recommandé (Groupe 1
avant Groupe 2) est cohérent.

---

## 5. Ordre recommandé des commits

1. **Groupe 4 — Sécurité & backend Supabase**
2. **Groupe 1 — UI/UX**
3. **Groupe 2 — Calls & LiveKit**
4. **Groupe 3 — News & signalements**
5. **Groupe 5 — Legal Gate**
6. **Groupe 6 — Documentation et tests transversaux**

### Justification

- **Groupe 4 en premier** : il est entièrement indépendant du frontend et établit
  les fondations (migrations, fonctions, tests pgTAP).
- **Groupe 1 ensuite** : stabilise la langue et la structure UI commune.
- **Groupe 2 puis Groupe 3** : fonctionnalités consommant l'UI et le backend.
- **Groupe 5** : Legal Gate dépend de l'UI/settings et reste désactivé.
- **Groupe 6 en dernier** : documentation et tests transversaux, sans impact
  fonctionnel.

---

## 6. Messages de commit proposés

| Groupe | Message |
|---|---|
| 1 | `feat(ui): switch remaining user-facing labels to English` |
| 2 | `feat(calls): stabilize call error handling and LiveKit lifecycle` |
| 3 | `feat(news): single source of truth for report reasons and stable error codes` |
| 4 | `feat(supabase): version auth triggers, document push contract, and stabilize pgTAP suite` |
| 5 | `feat(legal): add Legal Gate scaffolding behind disabled flag` |
| 6 | `docs: add audit reports and VideoCallUI test coverage` |

---

## 7. Commandes Git préparées (non exécutées)

### Groupe 4 — Sécurité & backend Supabase

```powershell
# Fichiers modifiés
git add -- "supabase/functions/delete-account/index.ts"
git add -- "supabase/functions/generate-call-token/index.ts"
git add -- "supabase/functions/send-push-notification/index.ts"
git add -- "supabase/migrations/20261230100000_harden_anon_access.sql"
git add -- "supabase/tests/call-system.test.sql"
git add -- "supabase/tests/group-calls.test.sql"
git add -- "supabase/tests/group-rpc-privileges.test.sql"
git add -- "supabase/tests/translate-message.test.sql"

# Fichiers non suivis
git add -- "supabase/migrations/20261230090000_version_auth_user_triggers.sql"
git add -- "supabase/tests/auth-trigger-privileges.test.sql"

# Contrôle
git diff --cached --check
git diff --cached --stat
git diff --cached

# Commit (non exécuté ici)
# git commit -m "feat(supabase): version auth triggers, document push contract, and stabilize pgTAP suite"
```

### Groupe 1 — UI/UX

```powershell
# Fichiers modifiés
git add -- ".gitignore"
git add -- "src/app/(app)/(tabs)/settings.tsx"
git add -- "src/app/(app)/_layout.tsx"
git add -- "src/app/(app)/chat/[conversationId].tsx"
git add -- "src/app/(app)/profile-edit.tsx"
git add -- "src/app/(auth)/login.tsx"
git add -- "src/features/messages/hooks/useChatAudioRecorder.ts"
git add -- "src/features/messages/hooks/useConversation.ts"
git add -- "src/features/messages/hooks/useSendMessage.ts"
git add -- "src/features/messages/utils/chat-message.utils.ts"
git add -- "src/features/presence/components/PresenceLabel.tsx"
git add -- "src/services/audio.service.ts"
git add -- "src/services/file.service.ts"
git add -- "src/services/media.service.ts"
git add -- "src/services/message.service.ts"
git add -- "src/services/profile.service.ts"

# Contrôle
git diff --cached --check
git diff --cached --stat

# Commit (non exécuté ici)
# git commit -m "feat(ui): switch remaining user-facing labels to English"
```

### Groupe 2 — Calls & LiveKit

```powershell
# Fichiers modifiés
git add -- "src/app/(app)/chat/__tests__/[conversationId].group-calls-enabled.test.tsx"
git add -- "src/features/calls/components/IncomingCallModal.tsx"
git add -- "src/features/calls/components/VideoCallUI.tsx"
git add -- "src/features/calls/components/__tests__/IncomingCallModal.group.test.tsx"
git add -- "src/features/calls/hooks/__tests__/useIncomingCalls.test.ts"
git add -- "src/features/calls/hooks/__tests__/useLiveKitRoom.test.ts"
git add -- "src/features/calls/hooks/useCallStatus.ts"
git add -- "src/features/calls/hooks/useLiveKitRoom.ts"
git add -- "src/services/call.service.ts"

# Contrôle
git diff --cached --check
git diff --cached --stat

# Commit (non exécuté ici)
# git commit -m "feat(calls): stabilize call error handling and LiveKit lifecycle"
```

### Groupe 3 — News & signalements

```powershell
# Fichiers modifiés
git add -- "src/features/news/components/NewsPostCard.tsx"
git add -- "src/features/news/components/__tests__/NewsPostCard.test.tsx"
git add -- "src/features/news/hooks/__tests__/useComments.test.ts"
git add -- "src/features/news/hooks/useComments.ts"
git add -- "src/features/news/reportReasons.ts"
git add -- "src/services/news.service.ts"

# Contrôle
git diff --cached --check
git diff --cached --stat

# Commit (non exécuté ici)
# git commit -m "feat(news): single source of truth for report reasons and stable error codes"
```

### Groupe 5 — Legal Gate

```powershell
# Fichiers modifiés (aucun)

# Fichiers non suivis
git add -- "src/__tests__/release-flags.test.ts"
git add -- "src/app/(app)/(tabs)/__tests__/settings-legal.test.tsx"
git add -- "src/app/(app)/legal/[doc].tsx"
git add -- "src/app/(app)/legal/__tests__/[doc].test.tsx"
git add -- "src/features/legal/__tests__/legalContent.test.ts"
git add -- "src/features/legal/components/LegalGate.tsx"
git add -- "src/features/legal/components/__tests__/LegalGate.test.tsx"
git add -- "src/features/legal/config.ts"
git add -- "src/features/legal/hooks/__tests__/useLegalAcceptance.disabled.test.ts"
git add -- "src/features/legal/hooks/__tests__/useLegalAcceptance.enabled.test.ts"
git add -- "src/features/legal/hooks/useLegalAcceptance.ts"
git add -- "src/features/legal/legalContent.tsx"
git add -- "src/services/__tests__/legal.service.test.ts"
git add -- "src/services/legal.service.ts"
git add -- "docs/legal/terms.md"
git add -- "docs/legal/privacy.md"

# Contrôle
git diff --cached --check
git diff --cached --stat

# Commit (non exécuté ici)
# git commit -m "feat(legal): add Legal Gate scaffolding behind disabled flag"
```

### Groupe 6 — Documentation et tests transversaux

```powershell
# Fichiers modifiés (aucun)

# Fichiers non suivis
git add -- "docs/audit-corrections-2027-01-02.md"
git add -- "docs/mission-2.10-final-audit-2027-01-02.md"
git add -- "docs/mission-2.11-commit-preparation-2027-01-02.md"
git add -- "docs/mission-2.8-pgtap-diagnostic-2027-01-02.md"
git add -- "docs/mission-2.9-pgtap-corrections-2027-01-02.md"
git add -- "src/features/calls/components/__tests__/VideoCallUI.test.tsx"

# Contrôle
git diff --cached --check
git diff --cached --stat

# Commit (non exécuté ici)
# git commit -m "docs: add audit reports and VideoCallUI test coverage"
```

---

## 8. Résultats des validations disponibles

| Validation | Résultat de référence |
|---|---|
| Jest | 581 tests passés, 3 ignorés |
| pgTAP | 134 tests passés |
| TypeScript (`npx tsc --noEmit`) | 0 erreur |
| Expo lint (`npx expo lint`) | 0 erreur |
| `git diff --check` | 0 erreur |

Aucun test complet n'a été relancé dans cette mission. Les résultats antérieurs
restent les références.

---

## 9. Décision sur la migration Auth

### `supabase/migrations/20261230090000_version_auth_user_triggers.sql`

**Décision : ajouter au suivi Git** dans le Groupe 4.

Justification :
- Aucune autre migration suivie ne versionne les triggers `on_auth_user_created`
  et `on_yacu_user_created`.
- La migration est nécessaire pour reconstruire une base locale ou provisionnée
  à partir de zéro.
- Son exécution en production sera sans effet visible (commandes idempotentes et
  `create or replace trigger`), mais elle complète l'historique.
- La production possède déjà les triggers et le grant, donc il n'y a pas de
  divergence fonctionnelle.

### `supabase/migrations/20261230100000_harden_anon_access.sql`

**Décision : conserver le diff restant** (nettoyage de whitespace final uniquement).

Justification :
- Le doublon idempotent a été supprimé en Mission 2.11.
- Le diff restant est le nettoyage de whitespace final hérité de la Mission 2.7.
- La logique de sécurité n'est pas modifiée.

---

## 10. Risques et prérequis

| Risque | Gravité | Mitigation |
|---|---|---|
| `20261230090000` ajoutée au suivi mais exécutée ensuite en production | Faible | Commandes idempotentes ; tester en staging. |
| Placeholders juridiques | Haute si `LEGAL_GATE_ENABLED=true` | Ne pas activer avant remplacement. |
| TTL LiveKit 3h | Moyenne | Mission séparée de renouvellement. |
| Dépendance entre Groupe 1 et Groupe 2/3/5 | Moyenne | Respecter l'ordre recommandé. |
| `git diff --cached` non vérifié au moment des futurs commits | Moyenne | Exécuter systématiquement `git diff --cached` avant chaque commit. |

---

## 11. Verdict final

**READY WITH CONDITIONS**

Les six groupes sont cohérents, les commandes sont préparées et les dépendances
sont identifiées. La condition restante est la confirmation explicite de
l'utilisateur pour :

1. Ajouter `supabase/migrations/20261230090000_version_auth_user_triggers.sql`
   au suivi Git (recommandé).
2. Exécuter les commits dans l'ordre proposé.

Aucun commit, push, merge, migration ou déploiement n'a été effectué.
