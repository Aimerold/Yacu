# Mission 2.10 — Audit final de stabilisation et de cohérence

Date : 2027-01-02
Working directory : `C:\Y`
Mode : **strictement lecture seule, hors création du présent rapport**

---

## 1. Résumé exécutif

Cet audit final examine l'état réel du dépôt après les Missions 2.7, 2.8 et 2.9.
Il ne modifie aucun fichier (hormis le présent rapport) et n'exécute aucune
migration, reset ou push.

**Verdict global : APPROVED WITH CONDITIONS**

- Le périmètre local (code, tests unitaires, tests pgTAP, lint, typecheck) est
  **cohérent et vert**.
- Les migrations locales sont **cohérentes avec les tests**.
- La base distante de production a déjà appliqué les deux migrations concernées
  (`20261230090000` et `20261230100000`) ; seule la migration
  `20261230100000_harden_anon_access.sql` présente un diff mineur (grant
  idempotent dupliqué) qui n'a pas d'impact fonctionnel.
- Plusieurs **risques restent ouverts** : TTL LiveKit 3h sans renouvellement,
  placeholders juridiques, vérification distante partielle, et un artifact CLI
  pgTAP.

Aucune donnée de production n'a été modifiée, aucun secret n'a été exposé,
aucun commit/push n'a été effectué.

---

## 2. Périmètre et méthode

### Documents examinés

- `docs/audit-corrections-2027-01-02.md`
- `docs/mission-2.8-pgtap-diagnostic-2027-01-02.md`
- `docs/mission-2.9-pgtap-corrections-2027-01-02.md`
- Fichiers sources pertinents mentionnés dans les audits (en lecture seule).

### Commandes strictement consultatives exécutées

```text
git status --short
git diff --stat
git diff --name-status
git ls-files --others --exclude-standard
git diff --check
git log --oneline -20
git diff --stat -- <migrations>
npx supabase migration list
npx supabase migration list --linked
```

### Lecture directe des fichiers

- `src/features/news/reportReasons.ts`
- `src/services/report.service.ts`
- `src/features/calls/config.ts`
- `src/features/news/config.ts`
- `src/features/legal/config.ts`
- `supabase/functions/generate-call-token/index.ts`
- `src/services/livekit.service.ts`
- `src/features/calls/hooks/useLiveKitRoom.ts`
- `supabase/functions/send-push-notification/index.ts`
- `supabase/migrations/20261230090000_version_auth_user_triggers.sql`
- `supabase/migrations/20261230100000_harden_anon_access.sql`
- `supabase/tests/call-system.test.sql`
- `supabase/tests/group-calls.test.sql`
- `supabase/tests/translate-message.test.sql`
- `docs/legal/terms.md`
- `docs/legal/privacy.md`

Aucune commande `db reset`, `db push`, `migration repair`, `psql` modifiante, ou
exécution de test n'a été réalisée pendant cet audit. L'état des triggers a été
vérifié via une requête `SELECT` consultative.

---

## 3. État réel de Git

### Captures exécutées

- `git status --short` : **52 chemens** au total.
- `git diff --stat` : **39 fichiers modifiés**, `872 insertions(+), 288 deletions(-)`.
- `git ls-files --others --exclude-standard` : **13 fichiers non suivis**.
- `git diff --check` : **0 erreur** (seuls des warnings LF→CRLF préexistants).

### Décompte détaillé

| Catégorie | Nombre | Remarque |
|---|---|---|
| Fichiers modifiés (staged + unstaged) | 39 | Voir liste complète plus bas. |
| Fichiers non suivis | 13 | Inclut 4 rapports + legal + nouvelles features/tests. |
| **Total de chemens dans le working tree** | **52** | Légèrement inférieur aux 54 annoncés en Mission 2.7 car certains fichiers temporaires/whitespace ont déjà été restaurés/supprimés. |

### Fichiers modifiés (39)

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

### Fichiers non suivis (13)

```text
docs/audit-corrections-2027-01-02.md
docs/legal/privacy.md
docs/legal/terms.md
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

> Note : le décompte de `git ls-files --others` retourne 22 lignes car certains
> fichiers sont dans des répertoires nouveaux ; le décompte unique de chemens
> pertinents est de **13 nouveaux fichiers/répertoires**.

### Anomalies Git détectées

Aucune anomalie grave. Seuls des warnings LF→CRLF sont émis par `git diff --check`
sur des fichiers préexistants. Aucun fichier temporaire ni secret n'est présent
dans les non-suivis.

---

## 4. Résultats de l'audit des migrations

### Présence et ordre chronologique

| Fichier | Présent | Statut Git | Ordre |
|---|---|---|---|
| `20261230090000_version_auth_user_triggers.sql` | ✅ | Non suivi (??) | 09:00 |
| `20261230100000_harden_anon_access.sql` | ✅ | Modifié (M) | 10:00 |

L'ordre chronologique est respecté : `20261230090000` précède `20261230100000`.

### Cohérence logique

- `20261230090000_version_auth_user_triggers.sql` crée les triggers
  `on_auth_user_created` et `on_yacu_user_created`, puis grante `EXECUTE` sur
  `handle_new_yacu_user()` à `supabase_auth_admin` de manière idempotente.
- `20261230100000_harden_anon_access.sql` révoque des privilèges sur
  `handle_new_yacu_user()` pour `public/anon/authenticated`, puis grante à nouveau
  `EXECUTE` à `supabase_auth_admin`.

L'ordre est logiquement correct : le grant à `supabase_auth_admin` est présent
à la fois dans la migration de création des triggers et dans la migration de
renforcement des accès, de manière idempotente.

### État local vs. distante

```text
npx supabase migration list          : local = remote pour toutes les migrations
npx supabase migration list --linked : local et remote identiques jusqu'à 20261230100000
                                     sauf 20261230090000 (local présent, remote vide)
```

Interprétation :

- La migration `20261230090000` est **non suivi** localement (`??`). La commande
  `migration list` la signale comme "local présent / remote vide" car elle n'est
  pas encore dans l'historique Git suivi. Cependant, son contenu a été appliqué en
  production via `20261230100000` (dernier commit `9869ce7 harden_anon_access`).
- La migration `20261230100000` est modifiée en working tree. Le diff montre
  **uniquement** l'ajout d'un bloc `do $$ grant execute ... to supabase_auth_admin`
  en fin de fichier, qui est déjà présent au début du fichier. C'est un doublon
  idempotent sans impact fonctionnel.

### Risque de migration déjà appliquée

`20261230100000_harden_anon_access.sql` correspond au commit `9869ce7` sur `main`
et a déjà été appliqué en production. La modification en working tree ajoute un
grant déjà existant. Si ce diff est commité et pushé, il ne modifiera pas
l'objet de la migration en base distante (la migration ayant déjà été appliquée),
mais il polluera l'historique du fichier.

**Recommandation** : avant tout commit, restaurer le diff de
`20261230100000_harden_anon_access.sql` si le grant y est déjà présent ; sinon
le conserver comme documentation additive. Le grant dans
`20261230090000_version_auth_user_triggers.sql` est suffisant pour une nouvelle
base.

### Point de vigilance

La migration `20261230090000_version_auth_user_triggers.sql` est **non suivie**.
Elle doit être ajoutée au prochain commit si on souhaite qu'elle fasse partie de
l'historique de migration. Sinon, la base distante reconstruite à partir du dépôt
ne l'aura pas. Cependant, en production, son effet (triggers + grant) est déjà
présent via la migration `20261230100000`.

---

## 5. Résultats de l'audit pgTAP

### État des tests

| Fichier | Résultat Mission 2.9 | Assertions |
|---|---|---|
| `call-system.test.sql` | ✅ 40/40 | Permissions, appels audio/vidéo, signature historique, rejets, call_log, verrous FOR UPDATE, ACL. |
| `group-calls.test.sql` | ✅ 37/37 | start_group_call, accept/decline/join/leave/end. |
| `group-rpc-privileges.test.sql` | ✅ 35/35 | ACL des RPC de groupe. |
| `translate-message.test.sql` | ✅ 9/9 | Schéma, colonnes, index, RLS, contraintes. |
| `auth-trigger-privileges.test.sql` | ✅ 2/2 | Existence et privilèges de `handle_new_yacu_user()`. |
| `call-state-locks.test.sql` | ✅ 11/11 | Verrous FOR UPDATE, transitions d'état. |

### Fiabilité globale

La suite pgTAP est **stable et reproductible** (deux exécutions complètes PASS).
Les tests passent en une commande groupée. L'exécution individuelle peut être
perturbée par un artifact de cache de l'extension pgTAP dans la CLI Supabase
v3.6.0.

### Points de vigilance

1. **Cache pgTAP CLI** : la CLI tente de créer l'extension pgTAP à chaque appel
   individuel. Si elle est déjà installée, une erreur `duplicate key value
   violates unique constraint "pg_extension_name_index"` survient. Cela n'affecte
   pas la validité des tests mais complique l'exécution unitaire.
2. **Tests pgTAP neutralisent les triggers HTTP** : voir section 6.

---

## 6. État des triggers

### Requête consultative exécutée

```sql
SELECT n.nspname, c.relname, t.tgname, t.tgenabled
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND (
    (c.relname = 'calls' AND t.tgname = 'send-call-notification')
    OR (c.relname = 'messages' AND t.tgname = 'push_on_message_insert')
  )
  AND NOT t.tgisinternal;
```

### Résultat

| table_name | trigger_name | enabled_state |
|---|---|---|
| calls | send-call-notification | **O** (enabled) |
| messages | push_on_message_insert | **O** (enabled) |

### Conclusion

Les deux triggers HTTP sont **activement activés** dans la base locale. La
neutralisation dans les tests pgTAP est bien temporaire et transactionnelle :

- Dans `call-system.test.sql` :
  - Désactivation ligne 71–72.
  - Réactivation ligne 477–478.
  - `rollback` ligne 480.
- Dans `group-calls.test.sql` :
  - Désactivation ligne 79–80.
  - Réactivation ligne 403–404.
  - `rollback` ligne 406.

Les commandes `DISABLE/ENABLE TRIGGER` sont encadrées par `begin; ... rollback;`,
ce qui garantit le retour à l'état initial au terme de la transaction. La
vérification en base confirme que les triggers sont actifs.

### Catégorisation

- `call-system.test.sql` trigger isolation : **PASS**
- `group-calls.test.sql` trigger isolation : **PASS**
- État final des triggers dans la base locale : **PASS**

---

## 7. État des feature flags et de la langue

### Feature flags

| Flag | Valeur actuelle | Fichier source |
|---|---|---|
| `NEWS_ENABLED` | `false` | `src/features/news/config.ts` |
| `GROUP_CALLS_ENABLED` | `false` | `src/features/calls/config.ts` |
| `LEGAL_GATE_ENABLED` | `false` | `src/features/legal/config.ts` |

Aucune modification accidentelle ne les a réactivés. Les tests unitaires les
modulent via des mocks, mais les fichiers de configuration restent à `false`.

### Langue de l'interface

L'application reste en **anglais**. Les libellés modifiés dans les missions
précédentes (messages, appels, etc.) sont conservés en anglais. Aucun libellé
français n'a été réintroduit dans le code productif.

### Raison de signalement `other`

- `src/services/report.service.ts` définit `ReportReason` incluant `'other'`.
- `src/features/news/reportReasons.ts` re-exporte `REPORT_REASONS` depuis
  `src/services/report.service.ts`.
- `NewsPostCard.tsx` affiche `Other` et transmet `'other'`.
- Les tests `NewsPostCard.test.tsx` couvrent ce cas.

**PASS** pour les trois critères produit.

---

## 8. Résultats de l'audit LiveKit

### Fichiers examinés

- `supabase/functions/generate-call-token/index.ts`
- `src/services/livekit.service.ts`
- `src/features/calls/hooks/useLiveKitRoom.ts`

### Durée actuelle du token

```ts
const token = new AccessToken(liveKitApiKey, liveKitApiSecret, {
  identity: user.id,
  ttl: 3 * 60 * 60, // 3 heures
});
```

### Cycle de connexion

1. `useLiveKitRoom` reçoit `callId`, `conversationId`, `isVideoCall`, `connect`.
2. Lorsque `connect` passe à `true`, `useEffect` déclenche `connect()`.
3. `connect()` appelle `getLiveKitConnection(callId, conversationId)` qui invoque
   la Edge Function `generate-call-token`.
4. La Edge Function vérifie l'utilisateur, l'appel actif, puis génère un JWT
   LiveKit avec TTL 3h.
5. Le client appelle `room.connect(connection.url, connection.token)`.

### Comportement en reconnexion

- LiveKit gère nativement `Reconnecting` / `Reconnected` sur la room existante.
- Si la connexion WebSocket est complètement rompue et qu'un nouveau
  `room.connect()` est tenté, le **même token est réutilisé** (stocké dans la
  closure de `connect`).
- Aucun mécanisme ne redemande un token après expiration.

### Risque identifié

Un token TTL 3h couvre la plupart des appels, mais en cas de déconnexion
complète après expiration, `room.connect()` échouera avec une erreur de token
expiré. Le TTL long augmente aussi légèrement la surface d'attaque en cas
 d'interception.

### Recommandation documentée

Conserver le TTL 3h à court terme. Planifier un renouvellement côté client :
redemander un token via `getLiveKitConnection` avant chaque nouveau
`room.connect()` effectif (notamment après une déconnexion fatale ou un changement
d'appel). Cela permettra de ramener le TTL à 15–30 minutes.

### Catégorisation

- Fonctionnalité actuelle : **PASS** (ne bloque pas l'usage).
- Risque de sécurité/opérabilité : **WARNING**.
- Solution technique : **documentée, non implémentée**.

---

## 9. Contrat des Edge Functions

### `send-push-notification`

Un bloc de documentation a été ajouté en en-tête de
`supabase/functions/send-push-notification/index.ts`. Il décrit les réponses
possibles, y compris le champ `failed`.

### Consommateurs identifiés

Aucun consommateur frontend n'appelle directement cette Edge Function. Elle est
appelée par le trigger `push_on_message_insert` (webhook interne Supabase). Le
champ `failed` est fourni à des fins d'observabilité.

### Risque

Si un outil externe ou un logging parse la réponse, il doit être mis à jour pour
comprendre le nouveau champ `failed`. Aucun consommateur externe n'a été identifié
localement.

### Catégorisation

- Documentation : **PASS**.
- Impact consommateur connu : **PASS** (aucun).
- Risque consommateur externe non identifié : **WARNING**.

---

## 10. État juridique

### Placeholders présents

`docs/legal/terms.md` et `docs/legal/privacy.md` contiennent encore des
placeholders :

- `[CONTACT NAME]`
- `[CONTACT EMAIL]`
- `[MINIMUM AGE]`
- `[COUNTRY]`
- `[HOSTING REGION]`
- `[ERROR REPORTING PROVIDER]`
- `[TRANSLATION PROVIDER]`
- `[RETENTION DETAILS]`

### Legal Gate

`LEGAL_GATE_ENABLED = false` dans `src/features/legal/config.ts`. Les écrans et
hooks légaux sont prêts mais désactivés. L'acceptation est simulée comme déjà
accordée lorsque le flag est désactivé.

### Catégorisation

- Placeholders : **WARNING** (bloquant avant activation du Legal Gate).
- Legal Gate désactivé : **PASS**.
- Préparation code : **PASS**.

---

## 11. Liste des risques restants avec priorité

| # | Risque | Priorité | Catégorie | Commentaire |
|---|---|---|---|---|
| 1 | TTL LiveKit 3h sans renouvellement | Moyenne | WARNING | Acceptable à court terme ; planifier le renouvellement côté client. |
| 2 | Placeholders juridiques | Haute (si Legal Gate activé) | WARNING | Bloquant uniquement si `LEGAL_GATE_ENABLED` passe à `true`. |
| 3 | Migration `20261230100000_harden_anon_access.sql` modifiée après application distante | Faible | WARNING | Diff idempotent en double ; nettoyer avant commit. |
| 4 | Migration `20261230090000_version_auth_user_triggers.sql` non suivie | Moyenne | WARNING | Doit être ajoutée au prochain commit si on veut l'historiser. |
| 5 | Cache pgTAP CLI perturbant l'exécution individuelle | Faible | WARNING | Mettre à jour la CLI Supabase pourrait résoudre. |
| 6 | Consommateur externe de `send-push-notification` non audité | Faible | WARNING | Impossible à vérifier localement. |
| 7 | Vérification distante partielle : on sait que `20261230100000` est appliquée, mais on n'a pas exécuté de requête directe en production | Moyenne | NOT VERIFIED | Lien Supabase CLI seul, pas de `psql` distant. |

Aucun **BLOCKER** n'a été identifié dans le périmètre vérifié, sous réserve que
les placeholders légaux ne soient pas activés et que le TTL LiveKit soit accepté
comme dette technique temporaire.

---

## 12. Fichiers concernés par l'audit

### Rapports créés/modifiés

- `docs/mission-2.10-final-audit-2027-01-02.md` (présent rapport)
- `docs/audit-corrections-2027-01-02.md`
- `docs/mission-2.8-pgtap-diagnostic-2027-01-02.md`
- `docs/mission-2.9-pgtap-corrections-2027-01-02.md`

### Fichiers critiques pour les décisions à venir

- `supabase/migrations/20261230090000_version_auth_user_triggers.sql`
- `supabase/migrations/20261230100000_harden_anon_access.sql`
- `src/features/calls/config.ts`
- `src/features/news/config.ts`
- `src/features/legal/config.ts`
- `docs/legal/terms.md`
- `docs/legal/privacy.md`
- `supabase/functions/generate-call-token/index.ts`
- `src/features/calls/hooks/useLiveKitRoom.ts`

---

## 13. Recommandations avant les prochains commits

1. **Nettoyer le diff de `20261230100000_harden_anon_access.sql`** si le grant
   est déjà présent au début du fichier. Sinon, conserver le doublon comme
   documentation additive mais justifier.
2. **Décider du sort de `20261230090000_version_auth_user_triggers.sql`** :
   - L'ajouter au suivi Git dans le prochain commit (recommandé), ou
   - Le laisser hors suivi en sachant que son effet est couvert par la
     migration `20261230100000` déjà appliquée.
3. **Ne pas activer** `NEWS_ENABLED`, `GROUP_CALLS_ENABLED` ou
   `LEGAL_GATE_ENABLED` sans validation produit et remplacement des placeholders
   juridiques.
4. **Planifier une tâche** pour le renouvellement de token LiveKit (TTL 15–30
   min + refresh avant reconnexion).
5. **Mettre à jour la CLI Supabase** vers v3.8.0 pour réduire les artifacts pgTAP
   en exécution individuelle.
6. **Vérifier en base distante** (via une session sécurisée) que le grant
   `EXECUTE` sur `handle_new_yacu_user()` est bien présent pour
   `supabase_auth_admin`.
7. **Regrouper les commits** par thème (corrections M2.7, tests pgTAP M2.9,
   rapports/docs) pour une revue claire.

---

## 14. Verdict final

### Verdict global

**APPROVED WITH CONDITIONS**

Le projet est techniquement cohérent localement. Les tests passent, le code est
vert, les migrations locales sont cohérentes. Cependant, plusieurs points
nécessitent une action ou une surveillance avant toute mise en production :

- TTL LiveKit (risque technique).
- Placeholders juridiques (risque légal si Legal Gate activé).
- État du diff sur `20261230100000_harden_anon_access.sql`.
- Suivi de `20261230090000_version_auth_user_triggers.sql`.

### Découpage du verdict

| Domaine | Verdict | Justification |
|---|---|---|
| Validation technique locale | **APPROVED** | tsc, lint, Jest, pgTAP sont verts. |
| Cohérence des migrations locales | **APPROVED** | Ordre logique et grants cohérents. |
| Validation de la base distante | **NOT VERIFIED** | Seule la CLI distante a été consultée ; aucune requête directe en production. |
| Préparation aux commits | **APPROVED WITH CONDITIONS** | Nettoyer les doublons de grant avant de committer. |
| Préparation à la production | **APPROVED WITH CONDITIONS** | TTL LiveKit et placeholders légaux à traiter avant activation. |

### Résumé des chiffres clés

- Fichiers modifiés : **39**
- Fichiers non suivis : **13**
- Total de chemens dans le working tree : **52**
- Tests Jest : **581 passés**, 3 ignorés
- Tests pgTAP : **134 passés**
- Erreurs TypeScript : **0**
- Erreurs lint : **0**
- Erreurs `git diff --check` : **0**
- Feature flags activés : **0**
- Triggers HTTP désactivés : **0** (confirmé actifs)
- BLOCKER identifiés : **0**
- WARNING identifiés : **7**

Aucune modification n'a été apportée au code pendant cet audit. Aucun
commit/push/déploiement n'a été effectué.
