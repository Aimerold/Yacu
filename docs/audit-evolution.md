# Suivi d’évolution — Audit technique du 13 décembre 2026

Ce document trace l’état des points d’audit identifiés le 13 décembre 2026.  
Source des codes : `docs/audit-2026-12-13.md`.

**Dernier commit de référence :** `8bc9437` (CI verte, 14 décembre 2026).

---

## Tableau de suivi complet

### P0 — Bloquants

| Code | Intitulé | Statut actuel | Preuve | Date de fermeture |
|------|----------|---------------|--------|-------------------|
| **P0-1** | Migration amitiés absente / noyée dans `000_full_schema.sql` | **FERMÉ** | Migration `20261214000000_create_friendships.sql` appliquée en prod (`supabase migration list --remote`), 10 tests SQL documentés dans `docs/fixes-validation.md`, commit `8bc9437` | 14 déc 2026 |
| **P0-2** | `000_full_schema.sql` obsolète / incohérent avec les migrations | **POST-BETA** | Plan validé (diagnostic « objets uniques à 000 »), extraction progressive en lots A1-A5, effort estimé 2-4 jours | — |
| **P0-3** | `delete-account` ne nettoie pas `chat-audio`, `chat-files`, `group-avatars` | **FERMÉ** | Edge Function redéployée (`functions deploy delete-account`), test suppression compte OK, commit `22c0381` | 13 déc 2026 |

### P1 — Importants

| Code | Intitulé | Statut actuel | Preuve | Date de fermeture |
|------|----------|---------------|--------|-------------------|
| **P1-1** | `search_available_users` ne filtre pas les blocages | **FERMÉ** | Migration `20261213150000_search_available_users_exclude_blocked.sql` appliquée en prod, commit `22c0381` | 13 déc 2026 |
| **P1-2** | `generate-call-token` importe `jsr:` au lieu de `npm:` | **FERMÉ** | Import `npm:@supabase/supabase-js@2`, fonction redéployée (`functions deploy generate-call-token`), commit `8bc9437` | 14 déc 2026 |
| **P1-3** | `app.json` configure encore `defaultChannel: "messages"` + son personnalisé | **FERMÉ** | `defaultChannel` → `messages_v2`, sounds retiré, build Android OK (pas d’erreur Custom sound), commit `22c0381` | 13 déc 2026 |
| **P1-4** | Pas de CI GitHub / tests ne tournent pas sur PR | **FERMÉ** | `.github/workflows/ci.yml` avec `tsc`, `lint`, `jest --ci --coverage --runInBand`, CI verte sur GitHub (run #51, commit `8bc9437`) | 14 déc 2026 |
| **P1-5** | CallKit iOS absent (appels entrants arrière-plan iOS) | **HORS SCOPE (beta Android d’abord)** | Aucune config CallKit dans le repo | — |

### P2 — Améliorations / dette

| Code | Intitulé | Statut actuel | Preuve | Date de fermeture |
|------|----------|---------------|--------|-------------------|
| **P2-1** | Accumulation de tokens Expo orphelins après réinstall/rebuild | **POST-BETA** | `register_push_token` fait `on conflict do update`, mais pas de `device_id` ni de purge > 30 j | — |
| **P2-2** | Pas de tests Deno pour les Edge Functions | **POST-BETA** | Aucun test Deno dans `supabase/functions/` | — |
| **P2-3** | `000_full_schema.sql` marqué comme non final | **POST-BETA (lié à P0-2)** | `000_full_schema.sql` contient encore `device_tokens` supprimée par `003_drop_device_tokens.sql` | — |
| **P2-4** | Table `device_tokens` obsolète toujours présente avec RLS | **POST-BETA** | Présente dans `000_full_schema.sql:1598` | — |

### P3 — Mineurs

| Code | Intitulé | Statut actuel | Preuve | Date de fermeture |
|------|----------|---------------|--------|-------------------|
| **P3-1** | `expo-doctor check` réseau instable | **POST-BETA** | `fetch failed` non bloquant | — |
| **P3-2** | Pas de Sentry / monitoring centralisé | **POST-BETA** | Absent de `package.json` | — |

---

## Prochaine étape : beta Android

### ✅ Ce qui est prêt pour le lancement

- Tous les points bloquants P0 sont fermés sauf la dette liée à `000_full_schema.sql` (P0-2), qui n’empêche pas un build Android.
- Tous les points P1 bloquants pour Android sont fermés (P1-1 à P1-4).
- La CI est verte sur `8bc9437`.
- Le build Android passe sans erreur « Custom sound » après la correction du canal de notification.

### ⚠️ Points à surveiller pendant les premiers tests beta

| Scénario | Pourquoi c’est critique | Comment vérifier |
|----------|-------------------------|------------------|
| **Notifications app tuée** | Les push FCM doivent se déclencher même quand l’app est en arrière-plan ou tuée par le système. | Envoyer un message et un appel depuis un autre compte ; vérifier la notification dans les deux cas. |
| **Appels à deux téléphones** | Le cycle d’appel (sonnerie, acceptation, refus, raccroche) doit rester cohérent en conditions réelles. | Tester A appelle B, B accepte, puis B raccroche ; vérifier les états et la libération du canal. |
| **Switch compte** | Le token push, l’état de présence et les abonnements Realtime doivent être réinitialisés proprement. | Se déconnecter, se reconnecter avec un autre compte, vérifier qu’aucune notification de l’ancien compte n’arrive. |
| **Désactivation push** | Désactiver les notifications dans les paramètres Android ou l’app doit être respecté sans crash ni boucle d’enregistrement. | Désactiver les push, envoyer un message, vérifier l’absence de notification et la stabilité de l’UI. |

### Conditions de validation de la beta

- Aucun crash critique lié aux notifications ou aux appels.
- Les appels fonctionnent entre deux vrais appareils Android sur réseau mobile et Wi-Fi.
- Le token push reste valide après mise à jour / réinstallation (vérifier visuellement dans la base).
- Le switch compte ne laisse pas de données de l’ancien compte en cache.

---

## Post-beta : chemin vers la prod publique

Ordre recommandé, du plus bloquant au plus transverse :

| # | Étape | Motivation | Effort estimé | Dépendances |
|---|-------|------------|---------------|-------------|
| 1 | **P0-2 — Réconciliation de `000_full_schema.sql`** | La base de référence actuelle est incohérente avec les migrations. Avant d’ouvrir la prod publique, il faut un `supabase db dump` recréable ou un `000_full_schema.sql` à jour. | 2-4 j | Aucune (plan validé) |
| 2 | **Tests Deno des Edge Functions (P2-2)** | Les fonctions critiques (`generate-call-token`, `delete-account`, push) doivent être testées automatiquement avant tout nouveau déploiement. | 3-5 j | P0-2 si on ajoute des fixtures de test |
| 3 | **Déduplication / nettoyage des tokens push (P2-1 + P2-4)** | Éviter l’accumulation de tokens orphelins et supprimer `device_tokens` obsolète. Implique d’ajouter un `device_id` fiable et une purge > 30 j. | 2-3 j | P2-2 pour tests Edge Function |
| 4 | **E2E Maestro** | Parcours critiques : login, envoi de message, appel, demande d’amitié, suppression de compte. | 4-6 j | P0-2, P2-2, P2-1 |
| 5 | **Sentry / monitoring centralisé (P3-2)** | Indispensable pour détecter les erreurs en prod publique. | 1-2 j | Aucune |
| 6 | **P1-5 — CallKit iOS** | Bloquant pour une prod iOS publique, mais non bloquant pour Android. | 3-5 j | Sentry pour le suivi des crashes iOS |
| 7 | **P3-1 — Stabilisation `expo-doctor check`** | Nettoyer les faux positifs réseau ou les dépendances à l’origine des `fetch failed`. | 0,5-1 j | Aucune |

### Détail des éléments mentionnés

- **P0-2** : extraire `000_full_schema.sql` en lots A1-A5 (fonctions, tables, RLS, triggers, indexes, seeds). Objectif : `supabase db reset` puis `supabase db diff` vide.
- **P1-5** : configurer `react-native-callkeep` ou l’équivalent Expo CallKit, ajouter le canal voip iOS, tester l’acceptation d’appel depuis l’écran verrouillé.
- **E2E Maestro** : commencer par les flows à haut risque : authentification, chat, appel, amitiés, suppression de compte.
- **Sentry** : installer `@sentry/react-native` via `npx expo install`, configurer la sourcemap, ajouter un flag `__DEV__` pour ignorer les erreurs locales.
- **Tests Deno** : utiliser `deno test` dans `supabase/functions/` avec une fixture Supabase de test ou un mock des clients.
- **Déduplication tokens** : ajouter `device_id` (ou utiliser `expo-constants` + `SecureStore`), migrer `push_tokens` vers `(user_id, device_id)`, supprimer `device_tokens`, purger les lignes sans `updated_at` récent.

---

## Notes techniques — migrations

### Redondance `20261215010000` / `20261215100000`

Deux migrations consécutives corrigent la même race condition sur l'acceptation
des appels :

- `20261215010000_fix_end_call_accepted_race.sql` : ajoute la garde
  `accepted → only ended/failed` dans `end_call` et la protection contre la
  double acceptation dans `update_call_status`. **Pas de verrouillage `FOR UPDATE`.**
- `20261215100000_protect_accepted_calls.sql` : recrée les deux fonctions avec
  **la même garde** plus un verrouillage `SELECT ... FOR UPDATE` pour sérialiser
  les appels concurrents.

**Version définitive en production :** `20261215100000` (dernière appliquée).
Les deux migrations sont déjà appliquées en prod, donc `20261215010000` est un
**doublon historique conservé pour l'historique des migrations**. Il ne faut
**pas supprimer** une migration déjà appliquée en production, ni tenter de les
fusionner sans une opération de réconciliation manuelle. L'état final des
fonctions est correct et sécurisé.

## Notes sur le problème 1 (écran d'appel entrant automatique)

### Android

- Implémentation retenue : module natif Expo minimal `modules/full-screen-call` qui
  construit une notification Android avec `setFullScreenIntent(true, true)`.
- La permission `android.permission.USE_FULL_SCREEN_INTENT` est ajoutée dans
  `app.json` (`android.permissions`).
- Le hook `usePushNotifications` écoute les notifications reçues au premier plan
  (`addNotificationReceivedListener`) et déclenche `presentFullScreenIncomingCall(...)`
  quand `type === 'incoming_call'`. Le listener de réponse est conservé pour le cas
  "app tuée puis ouverte par tap".

#### Android 14+ (API 34+) — action utilisateur requise

- À partir d'Android 14, la permission `USE_FULL_SCREEN_INTENT` n'est plus accordée
  automatiquement à l'installation. L'application doit la demander explicitement.
- Le module natif expose `canUseFullScreenIntent()` et
  `requestFullScreenIntentPermission()`. Si la permission est refusée
  définitivement, `openAppSettings()` redirige l'utilisateur vers les paramètres
  système de l'application pour qu'il active "Afficher les notifications à
  l'écran de verrouillage" / "Full-screen intents" manuellement.
- Le helper JS `ensureFullScreenIntentPermission()` est appelé au montage de
  `usePushNotifications` sur Android pour anticiper cette configuration.

### iOS

- iOS n'est pas couvert par ce module natif. L'app affiche une notification
  standard via `expo-notifications` en attendant l'intégration CallKit (P1-5).
- CallKit reste planifié en post-beta après Sentry et E2E (ordre #6 du tableau
  "Post-beta").

## Hors scope beta Android

| Code | Intitulé | Raison | Sortie attendue |
|------|----------|--------|-----------------|
| **P1-5** | CallKit iOS absent | La beta cible uniquement Android. CallKit est requis pour la prod publique iOS, pas pour valider Android. | Traitée en post-beta après Sentry et E2E (ordre #6). |
