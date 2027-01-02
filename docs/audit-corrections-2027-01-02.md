# Mission 2.7 — Corrections ciblées post-audit Yacu

Date : 2027-01-02
Working directory : `C:\Y`

---

## 1. Résumé des corrections

Cette mission traite les anomalies identifiées dans les rapports Mission 1 (revue approfondie) et Mission 2 (validation technique), en respectant les trois décisions produit confirmées :

1. **Langue de l'application : ENGLISH.** Les changements de libellés en anglais sont conservés.
2. **Raisons de signalement : KEEP `other`.** `other` est désormais disponible et testé dans le parcours News.
3. **TTL LiveKit : REVIEW.** Le TTL de 3 heures fait l'objet d'une analyse technique détaillée (voir §6). Aucune modification arbitraire n'a été apportée.

Corrections effectuées :

- **C1 — Raisons de signalement :** source unique via `src/services/report.service.ts`, `other` conservé, tests ajoutés.
- **C2 — TTL LiveKit :** analyse technique complète et recommandation.
- **C3 — Permissions des triggers Auth :** grant `EXECUTE` ajouté à la migration de création des triggers, test pgTAP ajouté.
- **C4 — Tests CallError :** utilisation de la classe réelle dans les tests de `IncomingCallModal`.
- **C5 — NewsError :** refactor de `getNewsErrorMessage` pour utiliser le code métier directement.
- **C6 — Contrat `send-push-notification` :** documentation du contrat de réponse.
- **C7 — Nettoyage :** restauration des changements de whitespace inutiles, suppression du fichier temporaire.
- **C8 — Commentaire `delete-account` :** commentaire corrigé pour refléter le véritable ordre de suppression.

Aucune migration distante n'a été appliquée. Aucun commit ni push n'a été effectué.

---

## 2. Fichiers modifiés et supprimés

### Fichiers modifiés (logique métier ou correction)

| Fichier | Correction |
|---|---|
| `src/features/news/reportReasons.ts` | Re-export de `src/services/report.service.ts` ; source unique des 5 raisons incluant `other`. |
| `src/features/news/components/__tests__/NewsPostCard.test.tsx` | Import de `reportPost` et ajout de 2 tests : présence de `Other` et transmission de la raison `other`. |
| `src/features/calls/components/__tests__/IncomingCallModal.group.test.tsx` | Utilisation de `CallError` réel via `jest.requireActual` ; ajout d'un test de fallback `Error.message`. |
| `src/app/(app)/chat/__tests__/[conversationId].group-calls-enabled.test.tsx` | Mock de `CallError` remplacé par `jest.requireActual`. |
| `src/services/news.service.ts` | Refactor de `getNewsErrorMessage` : dispatch par `switch` sur `getNewsErrorCode`, fallback textuel conservé. |
| `supabase/functions/delete-account/index.ts` | Commentaire corrigé ; whitespace de fin nettoyé. |
| `supabase/functions/send-push-notification/index.ts` | Documentation du contrat de réponse JSON. |
| `supabase/migrations/20261230090000_version_auth_user_triggers.sql` | Ajout du grant `EXECUTE` à `supabase_auth_admin` sur `handle_new_yacu_user()`. |
| `supabase/migrations/20261230100000_harden_anon_access.sql` | Nettoyage du whitespace de fin (logique inchangée). |

### Fichiers créés

| Fichier | Rôle |
|---|---|
| `supabase/tests/auth-trigger-privileges.test.sql` | Test pgTAP vérifiant que `supabase_auth_admin` a `EXECUTE` sur `handle_new_yacu_user()`. |

### Fichiers restaurés à HEAD / supprimés

| Fichier | Action | Raison |
|---|---|---|
| `src/features/calls/config.ts` | Restauré à HEAD | Changement de whitespace uniquement. |
| `src/features/news/config.ts` | Restauré à HEAD | Changement de whitespace uniquement. |
| `supabase/functions/send-call-notification/index.ts` | Restauré à HEAD | Diff = lignes vides uniquement. |
| `tmp-check-gitignore.js` | Supprimé | Fichier temporaire de diagnostic. |

---

## 3. Justification technique de chaque correction

### C1 — Raisons de signalement

**Problème** : `src/features/news/reportReasons.ts` définissait 4 raisons sans `other`, tandis que `src/services/report.service.ts` en définissait 5 avec `other`.

**Solution** : `src/features/news/reportReasons.ts` re-exporte désormais `ReportReason` et `REPORT_REASONS` depuis `src/services/report.service.ts`. Une seule source de vérité couvre toutes les raisons :

- `spam`
- `harassment`
- `inappropriate`
- `impersonation`
- `other`

**Validation backend** : les fonctions RPC `report_post(uuid, text)` et `report_comment(uuid, text)` vérifient uniquement la longueur (1–500 car.) ; la table `reports` a une contrainte CHECK acceptant `other` ; les tables `post_reports` et `comment_reports` n'ont qu'une contrainte de longueur. `other` est donc accepté partout.

### C2 — TTL LiveKit

**Analyse** : le token LiveKit est généré une seule fois par appel dans `generate-call-token/index.ts` avec `ttl: 3 * 60 * 60` (3 heures), puis transmis au client via `getLiveKitConnection` dans `src/services/livekit.service.ts`. Le client l'utilise pour `room.connect(connection.url, connection.token)`.

Points examinés :

1. **Renouvellement automatique** : aucun mécanisme de refresh de token n'existe côté client (`useLiveKitRoom.ts` appelle `getLiveKitConnection` uniquement dans `connect`).
2. **Reconnexion** : `useLiveKitRoom.ts` gère `Reconnecting` / `Reconnected` via la room LiveKit existante, mais ne demande pas de nouveau token. Si la connexion WebSocket est complètement rompue et qu'un nouveau `room.connect()` est tenté, le token original est réutilisé.
3. **Durée des appels** : sans limite produit explicite dans le code, 3 heures couvre les appels de très longue durée.
4. **Expiration en cours d'appel** : si le token expire alors que la room est déjà connectée, LiveKit maintient généralement la session côté serveur. Le risque concerne les nouvelles connexions (reconnexion complète après déconnexion).
5. **Token intercepté** : un token de 3 h, s'il est intercepté, permet de rejoindre `call:{callId}` tant que l'appel est actif et que le token n'a pas expiré. La room est liée à un `callId` actif.
6. **Alternative** : la bonne pratique serait un TTL court (15–30 min) avec rafraîchissement côté serveur à chaque reconnexion. Cela nécessite une modification de `useLiveKitRoom.ts` pour redemander un token avant `room.connect()` en cas de reconnexion, et une adaptation de `generate-call-token` pour accepter les reconnexions.

**Conclusion technique** :

- Le TTL de 3 heures est une **concession pragmatique** en l'absence de mécanisme de renouvellement. Il garantit qu'un appel long ou une reconnexion dans les 3 heures suivant le join ne sera pas bloqué par une expiration.
- Il n'est **pas justifié par une contrainte produit** explicite, mais il n'est pas non plus arbitrairement dangereux : le token n'est affiché nulle part, n'est pas journalisé, et la room est éphémère.
- **Recommandation** : conserver le TTL de 3 heures à court terme, mais planifier l'ajout d'un renouvellement de token côté client (redemander un token à chaque `room.connect()` après une déconnexion complète). Cela permettra de ramener le TTL à 15–30 minutes sans risquer de couper les appels longs.
- **Action de cette mission** : aucune modification du TTL, conformément à la décision produit REVIEW.

### C3 — Permissions des triggers Auth

**Problème** : la migration `20261230090000_version_auth_user_triggers.sql` créait les triggers sur `auth.users`, mais ne grantait pas `EXECUTE` à `supabase_auth_admin`. Le grant était ajouté seulement dans la migration suivante `20261230100000_harden_anon_access.sql`, ce qui est logiquement fragile pour une base reconstruite.

**Solution** : ajout du grant `EXECUTE` à `supabase_auth_admin` dans la migration `20261230090000_version_auth_user_triggers.sql` elle-même, de manière idempotente (`do $$ if exists pg_roles`). La migration `20261230100000_harden_anon_access.sql` conserve son propre grant défensif.

**Test pgTAP** : `supabase/tests/auth-trigger-privileges.test.sql` vérifie :

- l'existence de `public.handle_new_yacu_user()` ;
- que `supabase_auth_admin` possède `EXECUTE` sur cette fonction.

**Important** : aucune migration distante n'a été exécutée. Les migrations locales ont été modifiées de manière cohérente.

### C4 — Tests CallError

**Problème** : `IncomingCallModal.group.test.tsx` redéfinissait une classe `CallError` locale dans son `jest.mock`, et certains tests utilisaient `new Error(...)` au lieu de `CallError`.

**Solution** : le mock utilise `jest.requireActual('@/services/call.service')` pour obtenir la classe réelle. Les tests d'indisponibilité d'appel de groupe utilisent désormais `new CallError(code, message)`. Un test supplémentaire vérifie le fallback sur un `Error` classique avec `message.includes('forbidden')`.

### C5 — NewsError

**Problème** : `getNewsErrorMessage` traitait `NewsError.code` comme une chaîne de message, puis refaisait du pattern matching sur cette chaîne.

**Solution** : la fonction utilise maintenant `getNewsErrorCode(error)` pour un dispatch `switch` direct. Un fallback textuel est conservé pour les erreurs héritées non converties en `NewsError` ou dont le code n'est pas reconnu. Une fonction privée `getServerErrorMessage` extrait le message brut pour ce fallback. Les messages affichés restent identiques.

### C6 — Contrat `send-push-notification`

**Problème** : le champ `failed` a été ajouté à la réponse sans documentation.

**Solution** : ajout d'un bloc de documentation en en-tête de la Edge Function décrivant les codes de retour possibles et le rôle du champ `failed`. Aucun consommateur frontend n'a été identifié ; la fonction est appelée par webhook Supabase. Le champ `failed` est conservé pour l'observabilité.

### C7 — Nettoyage

Les fichiers suivants n'apportaient aucune valeur fonctionnelle et ont été restaurés/supprimés :

- `src/features/calls/config.ts`
- `src/features/news/config.ts`
- `supabase/functions/send-call-notification/index.ts`
- `tmp-check-gitignore.js`

Le whitespace signalé par `git diff --check` a été nettoyé dans `delete-account/index.ts` et `20261230100000_harden_anon_access.sql`.

### C8 — Commentaire `delete-account`

**Problème** : le commentaire indiquait que le compte auth était supprimé avant le profil pour éviter un "compte orphelin si la suppression relationnelle échoue", ce qui est l'inverse de la réalité (la suppression auth en premier repose sur la cascade).

**Solution** : commentaire corrigé pour indiquer que `profiles` référence `auth.users` avec `ON DELETE CASCADE`, que le profil est donc nettoyé automatiquement, et que la suppression explicite du profil est une redondance défensive.

---

## 4. Résultats des tests

Commandes exécutées après corrections :

```bash
git diff --check      # 0 problème
npx tsc --noEmit      # 0 erreur
npx expo lint         # 0 erreur
npx jest --ci --runInBand
```

Résultat Jest :

```text
Test Suites: 1 skipped, 63 passed, 63 of 64 total
Tests:       3 skipped, 581 passed, 584 total
Snapshots:   0 total
```

**Comparaison avec Mission 2** :

| Métrique | Mission 2 | Après corrections | Évolution |
|---|---|---|---|
| Suites passées | 63 | 63 | stable |
| Suites sautées | 1 | 1 | stable (`release-flags.test.ts` en l'absence de `CI`) |
| Tests passés | 578 | 581 | +3 (2 tests NewsPostCard reporting + 1 test CallError fallback) |
| Tests sautés | 3 | 3 | stable |

Tests ciblés supplémentaires exécutés avec succès :

- `npx jest src/features/news/components/__tests__/NewsPostCard.test.tsx`
- `npx jest src/features/calls/components/__tests__/IncomingCallModal.group.test.tsx`
- `npx jest src/features/news`

**Test pgTAP** : le fichier `supabase/tests/auth-trigger-privileges.test.sql` a été créé. Il n'a pas été exécuté localement faute d'instance Supabase locale démarrée ; il doit être validé via `supabase db test` avant déploiement.

---

## 5. État des migrations

Aucune migration distante n'a été exécutée. Les modifications portent uniquement sur les fichiers de migration locaux.

| Migration | Statut | Modification |
|---|---|---|
| `20261230090000_version_auth_user_triggers.sql` | Non suivi → modifié | Ajout du grant `supabase_auth_admin`. |
| `20261230100000_harden_anon_access.sql` | Modifié en working tree | Nettoyage whitespace ; logique inchangée. |

**Recommandation avant déploiement** : vérifier si `20261230100000_harden_anon_access.sql` a déjà été appliquée en production. Si oui, la modification apportée à `20261230090000_version_auth_user_triggers.sql` est suffisante car le grant final existe déjà. Si les deux n'ont pas encore été appliquées, l'ordre est désormais cohérent.

---

## 6. Analyse complète du TTL LiveKit et recommandation

(voir §3, section C2 pour le détail)

**Verdict** : conserver le TTL de 3 heures à court terme. Prévoir un mécanisme de renouvellement de token côté client pour pouvoir réduire le TTL à 15–30 minutes.

**Risque ouvert** : un token de 3 heures augmente légèrement la surface d'attaque si interception, mais reste limité par la durée de vie de la room et l'absence de journalisation.

---

## 7. Confirmation que `other` est conservé et accepté

- `src/services/report.service.ts` expose `other` dans `REPORT_REASONS`.
- `src/features/news/reportReasons.ts` re-exporte cette liste.
- `NewsPostCard.tsx` affiche `Other` et transmet la valeur `other` à `reportPost`.
- Les tests `NewsPostCard.test.tsx` vérifient la présence du bouton `Other` et l'appel `reportPost(post.id, 'other')`.
- Le backend (RPC `report_post`, tables `post_reports`, `comment_reports`, `reports`) accepte `other`.

---

## 8. Confirmation que l'anglais est conservé

Aucun des changements de langue anglaise n'a été restauré. Les fichiers concernés restent inchangés :

- `src/features/messages/hooks/useChatAudioRecorder.ts`
- `src/features/messages/hooks/useConversation.ts`
- `src/features/messages/hooks/useSendMessage.ts`
- `src/features/presence/components/PresenceLabel.tsx`
- `src/services/audio.service.ts`
- Composants et messages d'erreur des appels en anglais.

---

## 9. Risques encore ouverts

1. **Placeholders juridiques** : `docs/legal/terms.md` et `docs/legal/privacy.md` contiennent des placeholders. Le Legal Gate reste désactivé (`LEGAL_GATE_ENABLED = false`) ; ne pas l'activer avant remplacement.
2. **TTL LiveKit 3 h** : acceptable à court terme, mais à réduire dès qu'un renouvellement de token est implémenté.
3. **Test pgTAP** : créé mais non exécuté localement ; à valider avec `supabase db test`.
4. **Migration auth triggers** : ordre logique corrigé localement, mais la vérification en environnement partagé/prod nécessite une confirmation manuelle.
5. **Champ `failed` de `send-push-notification`** : documenté, mais aucun consommateur du webhook n'a été audité. Si un outil externe lit la réponse, il doit être mis à jour.
6. **Feature flags** : `NEWS_ENABLED`, `GROUP_CALLS_ENABLED` et `LEGAL_GATE_ENABLED` restent à `false` ; ne pas les activer sans validation produit.

---

## 10. État final de `git status --short`

```text
 M .gitignore
 M src/app/(app)/(tabs)/settings.tsx
 M src/app/(app)/_layout.tsx
 M src/app/(app)/chat/[conversationId].tsx
 M src/app/(app)/chat/__tests__/[conversationId].group-calls-enabled.test.tsx
 M src/app/(app)/profile-edit.tsx
 M src/app/(auth)/login.tsx
 M src/features/calls/components/IncomingCallModal.tsx
 M src/features/calls/components/VideoCallUI.tsx
 M src/features/calls/components/__tests__/IncomingCallModal.group.test.tsx
 M src/features/calls/hooks/__tests__/useIncomingCalls.test.ts
 M src/features/calls/hooks/__tests__/useLiveKitRoom.test.ts
 M src/features/calls/hooks/useCallStatus.ts
 M src/features/calls/hooks/useLiveKitRoom.ts
 M src/features/messages/hooks/useChatAudioRecorder.ts
 M src/features/messages/hooks/useConversation.ts
 M src/features/messages/hooks/useSendMessage.ts
 M src/features/messages/utils/chat-message.utils.ts
 M src/features/news/components/NewsPostCard.tsx
 M src/features/news/components/__tests__/NewsPostCard.test.tsx
 M src/features/news/hooks/__tests__/useComments.test.ts
 M src/features/news/hooks/useComments.ts
 M src/features/news/reportReasons.ts
 M src/features/presence/components/PresenceLabel.tsx
 M src/services/audio.service.ts
 M src/services/call.service.ts
 M src/services/file.service.ts
 M src/services/media.service.ts
 M src/services/message.service.ts
 M src/services/news.service.ts
 M src/services/profile.service.ts
 M supabase/functions/delete-account/index.ts
 M supabase/functions/generate-call-token/index.ts
 M supabase/functions/send-push-notification/index.ts
 M supabase/migrations/20261230100000_harden_anon_access.sql
?? docs/legal/
?? src/__tests__/
?? src/app/(app)/(tabs)/__tests__/
?? src/app/(app)/legal/
?? src/features/calls/components/__tests__/VideoCallUI.test.tsx
?? src/features/legal/
?? src/services/__tests__/legal.service.test.ts
?? src/services/legal.service.ts
?? supabase/migrations/20261230090000_version_auth_user_triggers.sql
?? supabase/tests/auth-trigger-privileges.test.sql
```

**Total** : 54 chemens (35 modifiés + 19 non suivi).

Aucun commit, aucun push, aucune migration distante, aucune donnée de production modifiée.
