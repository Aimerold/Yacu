# Audit technique — Yacu (C:\y)

**Date** : 21 décembre 2026  
**Branche** : `Yacu` (working tree clean)  
**Type** : audit read-only — aucun fichier modifié, aucune commande d'écriture exécutée  
**Scope** : application Expo/React Native + backend Supabase (Edge Functions, migrations SQL, RLS)  

---

## 1. Résumé exécutif (10 lignes)

1. Yacu est une application de messagerie instantanée et d'appels audio/vidéo privés construite avec Expo SDK 52, React Native 0.88, Supabase et LiveKit.
2. Le cœur conversationnel (liste de chats, messages texte/image/fichier/vocal, groupes, amitiés, présence, reçus) est fonctionnel et bien structuré UI → service → base de données → temps réel.
3. Les appels privés 1-to-1 audio/vidéo sont opérationnels : signalisation Supabase Realtime + RPC PostgreSQL, WebRTC via LiveKit, écran entrant/sortant, historique et log d'appel.
4. Les appels de groupe sont **partiellement préparés côté backend** (tables, RPC, transitions d'état) mais **totalement absents du frontend** : pas de bouton, pas de réception, token LiveKit bloquant.
5. La fonctionnalité « News / Fil d'actualité » (publications, réactions, commentaires, partages) est **inexistante** : ni onglet, ni table, ni service, ni écran.
6. La qualité est hétérogène : couverture de tests globale ~59 %, avec de bons hooks de calls/notifications et des services de média/fichier quasi non testés.
7. La CI GitHub existe et combine TypeScript, ESLint et Jest avec couverture ; la configuration EAS est présente pour Android/iOS/web.
8. Plusieurs incohérences backend sont à surveiller : `000_full_schema.sql` obsolète, `device_tokens` fantôme, et conflit de migrations sur `start_call`/`create_call_log_message` entre les migrations groupe et privées.
9. iOS manque CallKit, web n'a pas d'appel, Android 14+ nécessite une permission runtime pour les full-screen intents déjà gérée par un module natif.
10. L'application est prête pour une beta Android ciblée sur chat + appels privés, mais la prod publique nécessitera de réconcilier le schéma, tester les Edge Functions, stabiliser les tokens push et ajouter iOS CallKit.

---

## 2. Vue d'ensemble du projet

| Couche | Technologie | Fichiers clés |
|---|---|---|
| Frontend mobile | Expo SDK 52, React Native 0.88, React 19.3 | `package.json:16,42,40` |
| Navigation | Expo Router | `src/app/(app)/(tabs)/_layout.tsx`, `src/app/(app)/_layout.tsx` |
| Backend BaaS | Supabase (auth, Postgres, Realtime, Storage) | `src/lib/supabase.ts`, `supabase/migrations/` |
| Appels média | LiveKit + WebRTC | `@livekit/react-native`, `src/features/calls/hooks/useLiveKitRoom.ts` |
| Notifications | Expo Push + module natif `full-screen-call` | `src/lib/notifications.ts`, `src/features/notifications/hooks/usePushNotifications.ts` |
| CI / Build | GitHub Actions + EAS | `.github/workflows/ci.yml`, `eas.json` |

Navigation actuelle : 4 onglets authentifiés — **Chats**, **Contacts**, **Appels**, **Paramètres** (`src/app/(app)/(tabs)/_layout.tsx:23-86`). Aucun onglet « News/Actualité ».

---

## 3. Tableau de statut par fonctionnalité

Pour chaque fonctionnalité, on trace UI → API → DB → temps réel et on indique le % de complétion estimé.

| Fonctionnalité | UI | Service/API | DB / RLS | Temps réel | % | Remarques / Preuves |
|---|---|---|---|---|---|---|
| **Authentification (login/signup/mdp oublié)** | ✅ | ✅ | ✅ | ❌ | 90 % | `src/app/(auth)/login.tsx`, `src/services/auth.service.ts`, trigger `handle_new_yacu_user` dans `000_full_schema.sql:651` |
| **Profil (vue/édition/avatar)** | ✅ | ✅ | ✅ | ❌ | 85 % | `src/app/(app)/user/[id].tsx`, `src/app/(app)/profile-edit.tsx`, `src/services/profile.service.ts`, `src/services/avatar.service.ts` |
| **Amitiés (demande/accepter/refuser/supprimer)** | ✅ | ✅ | ✅ | ✅ | 90 % | `src/features/contacts/hooks/useFriendships.ts`, `src/services/friendship.service.ts`, RPC `send_friend_request`/`respond_friend_request`/`remove_friend`, Realtime `friendships:{userId}` (`friendship.service.ts:408`) |
| **Contacts (découverte/recherche)** | ✅ | ✅ | ✅ | ⚠️ | 80 % | `src/app/(app)/(tabs)/contacts.tsx`, `src/services/user-search.service.ts`, RPC `search_users`, présence via polling `get_presence` |
| **Conversations privées** | ✅ | ✅ | ✅ | ✅ | 95 % | `src/services/conversation.service.ts`, RPC `create_direct_conversation`, `get_conversation_overview` |
| **Groupes de chat** | ✅ | ✅ | ✅ | ⚠️ | 85 % | `src/app/(app)/create-group.tsx`, `src/app/(app)/group/[conversationId].tsx`, `src/services/group.service.ts`, RPC `create_group`/`get_group_members`/`add_group_members` — pas de Realtime dédié sur les membres |
| **Messages texte** | ✅ | ✅ | ✅ | ✅ | 95 % | `src/features/messages/hooks/useSendMessage.ts`, `src/services/message.service.ts:92`, `subscribeToConversationMessages` |
| **Messages image/fichier/vocal** | ✅ | ✅ | ✅ | ✅ | 90 % | `useSendMessage.ts`, `src/services/media.service.ts`, `src/services/file.service.ts`, `src/services/audio.service.ts`, Storage buckets `chat-images`, `chat-audio`, `chat-files` |
| **Édition/suppression de messages** | ✅ | ✅ | ✅ | ✅ | 90 % | `src/features/messages/hooks/useMessageActions.ts`, RPC `edit_message`/`delete_message` |
| **Indicateurs de saisie / enregistrement** | ✅ | ✅ | N/A | ✅ | 85 % | Canal broadcast `conversation:{id}` (`src/services/live.service.ts:140`), `useConversationLive.ts` |
| **Reçus / accusés de lecture** | ✅ | ✅ | ✅ | ✅ | 85 % | `src/services/receipt.service.ts`, RPC `get_peer_receipts`/`mark_conversation_read`, `useAppPresence.ts` |
| **Présence en ligne / dernière activité** | ✅ | ✅ | ✅ | ⚠️ | 80 % | `src/services/presence.service.ts`, RPC `touch_presence`/`get_presence`, `useContactPresence.ts` — polling toutes les 25 s, pas de Realtime temps réel |
| **Blocage / signalement** | ✅ | ✅ | ✅ | ❌ | 80 % | `src/services/block.service.ts`, `src/services/report.service.ts`, tables `blocked_users`, `reports` |
| **Appels privés audio/vidéo** | ✅ | ✅ | ✅ | ✅ | 90 % | `src/app/(app)/call/[callId].tsx`, `src/services/call.service.ts`, RPC `start_call`/`update_call_status`/`end_call`, LiveKit |
| **Appels de groupe** | ❌ | ❌ | ⚠️ | ❌ | 15 % | Backend prêt (`supabase/migrations/20261218202000_backend_group_call_foundations.sql`) mais aucune UI, aucun service frontend, token LiveKit bloque les invités |
| **Notifications push (messages + appels)** | ✅ | ✅ | ✅ | N/A | 85 % | `src/lib/notifications.ts`, Edge Functions `send-push-notification`/`send-call-notification`, `usePushNotifications.ts` |
| **Écran entrant plein écran Android** | ✅ | ✅ | N/A | N/A | 75 % | Module natif `modules/full-screen-call`, permission `USE_FULL_SCREEN_INTENT` (`app.json:17`) — mode data-only désactivé par défaut |
| **News / Fil d'actualité** | ❌ | ❌ | ❌ | ❌ | 0 % | Aucun onglet, table, service ou écran (`docs/audit-2026-12-13.md` confirme hors scope) |
| **Paramètres utilisateur** | ✅ | ✅ | ✅ | ❌ | 90 % | `src/app/(app)/(tabs)/settings.tsx`, `src/hooks/useUserSettings.ts`, table `user_settings` |
| **Suppression de compte** | ✅ | ✅ | ✅ | N/A | 90 % | Edge Function `delete-account`, `src/services/auth.service.ts:195` |

---

## 4. Taux de complétion global et par domaine

| Domaine | % estimé | Justification |
|---|---|---|
| Messagerie (chat) | 88 % | Tous les flux principaux sont implémentés et testés ; quelques services de média peu couverts |
| Appels privés | 90 % | Signalisation, média, UI, historique fonctionnels |
| Appels de groupe | 15 % | Backend prêt, frontend inexistant |
| Contacts / amitiés | 85 % | Flux complets, présence en polling |
| Groupes de chat | 85 % | Création/gestion membres/admin OK, pas de Realtime membre |
| Notifications push | 85 % | Push Expo + background task, full-screen intent data-only non activé par défaut |
| Authentification / compte | 90 % | Auth Supabase, profil, paramètres, suppression |
| News / Feed social | 0 % | Non implémenté |
| Tests / qualité | 59 % | Couverture globale, services média/fichier très faibles, pas de tests Deno Edge Functions |

**Complétion fonctionnelle globale estimée : ~72 %** (chat + appels privés très avancés, News absente, groupe appels absent).

---

## 5. Couverture de tests et qualité

| Métrique | Valeur | Source |
|---|---|---|
| Statements | 656 / 1117 = **58,7 %** | `coverage/clover.xml:4` |
| Branches | 433 / 891 = **48,6 %** | `coverage/clover.xml:4` |
| Fonctions | 121 / 218 = **55,5 %** | `coverage/clover.xml:4` |
| Lignes | similaire statements | `coverage/clover.xml:4` |

| Package | Statements | Branches | Méthodes | Remarque |
|---|---|---|---|---|
| `src.features.calls.hooks` | 90 % | 67 % | 90 % | Bon |
| `src.features.notifications.hooks` | 98 % | 79 % | 95 % | Très bon |
| `src.features.messages.components` | 68 % | 66 % | 52 % | Moyen |
| `src.features.messages.hooks` | 46 % | 38 % | 50 % | Faible (useSendMessage) |
| `src.features.messages.utils` | 100 % | 100 % | 100 % | Excellent |
| `src.hooks` | 98 % | 61 % | 100 % | Bon |
| `src.lib` | 70 % | 60 % | 52 % | Très hétérogène |
| `src.services` | 9 % | 2 % | 2 % | **Très faible** — audio, file, media, group |
| `src.utils` | 25 % | 10 % | 38 % | Faible |

**Constats qualité :**
- La CI GitHub Actions (`ci.yml:28-35`) exécute `tsc --noEmit`, `expo lint` et `jest --ci --coverage --runInBand`.
- ESLint utilise la config Expo (`eslint.config.js:6`).
- TypeScript est en `strict` (`tsconfig.json:4`).
- Aucun test Deno pour les Edge Functions (`supabase/functions/`).
- Les services de média (`audio.service.ts`, `file.service.ts`, `media.service.ts`, `group.service.ts`) sont quasi non testés.

---

## 6. Issues par sévérité

### 🔴 P0 — Bloquants / risques critiques

| # | Problème | Fichier / Ligne | Impact |
|---|---|---|---|
| P0-1 | **`000_full_schema.sql` obsolète et incohérent** avec les migrations appliquées (présence de `device_tokens` supprimée par ailleurs, fonctions remplacées) | `supabase/migrations/000_full_schema.sql` vs `docs/audit-2026-12-13.md:P0-2` | Impossible de recréer la base from scratch de manière fiable |
| P0-2 | **Conflit de migrations sur `start_call`/`create_call_log_message`** : `20261219000000_support_private_video_calls.sql` et `20261219010000_private_audio_video_calls.sql` écrasent la version groupe de `20261218202000_backend_group_call_foundations.sql` | `supabase/migrations/20261218202000_backend_group_call_foundations.sql:201-711` vs `20261219010000_private_audio_video_calls.sql:48-158` | Le backend groupe est théoriquement présent mais la fonction `start_call` finale est privée-only ; risque de régression |
| P0-3 | **Les appels de groupe sont impossibles** : pas de bouton (court-circuité), pas de réception, token LiveKit bloque les invités car `callee_id` est NULL | `src/app/(app)/chat/[conversationId].tsx:506`, `src/features/calls/hooks/useIncomingCalls.ts:34`, `supabase/functions/generate-call-token/index.ts:88-93` | Fonctionnalité annoncée comme en cours mais totalement inaccessible |
| P0-4 | **`messages_type_check` dans `000_full_schema.sql` ne connaît pas `audio`, `file`, `call_log`** | `supabase/migrations/000_full_schema.sql:343` (`CHECK (type = ANY (ARRAY['text','image']))`) | La migration initiale est incohérente avec les types utilisés ; heureusement écrasée par migrations ultérieures |

### 🟠 P1 — Importants

| # | Problème | Fichier / Ligne | Impact |
|---|---|---|---|
| P1-1 | **Token LiveKit ne vérifie pas la participation à un appel de groupe** (ni `call_participants`) | `supabase/functions/generate-call-token/index.ts:88-93` | Appels de groupe impossibles ; logique non extensible |
| P1-2 | **Statut `ongoing` des appels de groupe non reconnu par le frontend** | `src/services/call.service.ts:3-11`, `src/features/calls/hooks/useCallStatus.ts:28-35` | Si un groupe atteint `ongoing`, l'UI le considère comme terminal ou inconnu |
| P1-3 | **Appel `busy` retourné vers l'écran d'appel** au lieu d'afficher un simple retour/notification | `src/app/(app)/chat/[conversationId].tsx:522-528` | UX incohérente : l'appelant voit brièvement l'écran d'attente pour un appel déjà terminé |
| P1-4 | **Mode data-only full-screen intent non activé côté serveur** | `src/lib/background-call.ts:20-21`, `supabase/functions/send-call-notification/index.ts:27` | Sur Android, l'utilisateur ne voit qu'une notification classique, pas d'écran plein écran automatique |
| P1-5 | **iOS CallKit absent** | `src/lib/full-screen-call.ts:15-16`, `docs/audit-evolution.md:P1-5` | Appels entrants iOS en arrière-plan non gérés nativement |
| P1-6 | **Web : pas d'appel** | `src/app/(app)/call/[callId].web.tsx:1-38` | Web limité au chat |
| P1-7 | **Services média/fichier/group quasi non testés** | `coverage/clover.xml` packages `src.services` | Risque de régression sur les fonctionnalités clés |

### 🟡 P2 — Améliorations / dette technique

| # | Problème | Fichier / Ligne | Impact |
|---|---|---|---|
| P2-1 | **Table `device_tokens` obsolète toujours présente** | `supabase/migrations/000_full_schema.sql:1598`, `docs/audit-evolution.md:P2-4` | Confusion entre `device_tokens` et `push_tokens` |
| P2-2 | **Accumulation de tokens push orphelins** | `src/lib/notifications.ts`, `docs/audit-evolution.md:P2-1` | Pas de `device_id` fiable ni de purge > 30 j |
| P2-3 | **Pas de tests Deno pour les Edge Functions** | `supabase/functions/` | Non-régression difficile sur `generate-call-token`, `delete-account`, push |
| P2-4 | **Double source de sonnerie** (`IncomingCallModal` + `CallScreen`) | `src/features/calls/components/IncomingCallModal.tsx`, `src/app/(app)/call/[callId].tsx` | Risque de sonnerie résiduelle si nettoyage décalé |
| P2-5 | **Présence basée sur polling toutes les 25 s**, pas de Realtime temps réel | `src/features/presence/hooks/useAppPresence.ts:14` | Latence dans l'affichage « en ligne » |

### 🟢 P3 — Mineurs

| # | Problème | Fichier / Ligne | Impact |
|---|---|---|---|
| P3-1 | **`expo-doctor check` réseau instable** | `docs/audit-2026-12-13.md:P3-1` | Faux positifs en CI locale |
| P3-2 | **Sentry configuré dans `app.json` mais pas de flag `__DEV__` documenté** | `app.json:61-67` | Peut envoyer des erreurs locales en prod si mal filtré |
| P3-3 | **Écran `jobs.tsx` non enregistré dans la barre d'onglets** | `src/app/(app)/(tabs)/jobs.tsx`, `src/app/(app)/(tabs)/_layout.tsx:88` | Code mort ou fonctionnalité non exposée |

---

## 7. Roadmap priorisée

| # | Priorité | Étape | Effort | Dépendances |
|---|---|---|---|---|
| 1 | 🔴 P0 | **Réconcilier `000_full_schema.sql` avec les migrations** (diagnostic `supabase db diff` vide, extraire en lots) | 2-4 j | Aucune |
| 2 | 🔴 P0 | **Déterminer le sort des appels de groupe** : soit les supprimer du backend (rollback des tables/RPC), soit les implémenter frontend + corriger token LiveKit | 1-2 j de décision | P0-1 |
| 3 | 🟠 P1 | **Corriger `generate-call-token`** pour vérifier la participation via `call_participants` | 0,5-1 j | Décision groupe |
| 4 | 🟠 P1 | **Finaliser le mode data-only full-screen intent** ou documenter le fallback standard comme choix final | 1-2 j | Tests physiques Android |
| 5 | 🟠 P1 | **Ajouter CallKit iOS** pour les appels entrants en arrière-plan | 3-5 j | Sentry en place |
| 6 | 🟡 P2 | **Tests Deno des Edge Functions** (`generate-call-token`, `delete-account`, push) | 3-5 j | Fixtures de test |
| 7 | 🟡 P2 | **Nettoyer `device_tokens` et dédupliquer les tokens push** | 2-3 j | P2-2 |
| 8 | 🟡 P2 | **Augmenter la couverture des services média/fichier/groupe** | 3-5 j | Refactoring si nécessaire |
| 9 | 🟢 P3 | **Stabiliser `expo-doctor`** et documenter Sentry | 0,5-1 j | Aucune |
| 10 | ⚫ | **News / Fil d'actualité** : décider si hors scope produit ou future milestone | N/A | Décision produit |

---

## 8. Questions ouvertes

1. **Appels de groupe** : faut-il les implémenter complètement (UI, service, token, statut `ongoing`) ou retirer le backend inutilisé pour alléger la base ?
2. **News / Fil d'actualité** : cette fonctionnalité est-elle toujours dans la roadmap produit, ou l'application se concentre désormais sur la messagerie + appels ?
3. **`000_full_schema.sql`** : est-il utilisé comme base de référence pour de nouveaux environnements ? Si oui, la réconciliation est urgente.
4. **Tokens push** : quelle stratégie adopter pour le multi-appareil (un token par appareil vs un seul token par utilisateur) ?
5. **Beta Android** : la beta cible-t-elle uniquement chat + appels privés, ou faut-il inclure les groupes d'appel avant le lancement ?
6. **Web** : l'appel web est-il prévu, ou web restera-t-il une vue lecture seule du chat ?

---

## 9. Détails par domaine

### 9.1 Messagerie

- **Liste des conversations** : `src/app/(app)/(tabs)/chats.tsx` charge `getMyConversations()` et s'abonne à `subscribeToMyMessages` pour rafraîchir. Filtre local par nom.
- **Conversation** : `src/app/(app)/chat/[conversationId].tsx` gère texte, image, fichier, vocal, réponse, édition, suppression, blocage, présence, indicateurs de saisie.
- **Messages** : `src/services/message.service.ts` fournit CRUD + `subscribeToConversationMessages` (INSERT/UPDATE). Pagination par `created_at`/`id`.
- **Groupes** : création (`create-group.tsx`), gestion (`group/[conversationId].tsx`), rôles admin/membre, ajout de membres (`add-members`), avatar.

### 9.2 Appels

- **Privés** : `startAudioCall`/`startVideoCall` (`src/services/call.service.ts:81-94`) → RPC `start_call` (`supabase/migrations/20261219010000_private_audio_video_calls.sql:48-158`) → écran `call/[callId].tsx` → LiveKit via `useLiveKitRoom.ts`.
- **Signalisation temps réel** : `useIncomingCalls.ts` écoute `incoming-calls:{userId}` sur `calls` filtre `callee_id=eq.{userId}` ; `useCallStatus.ts` écoute `call-status:{callId}`.
- **Groupe** : backend complet (`20261218202000_backend_group_call_foundations.sql`) mais frontend absent. Voir P0-3.

### 9.3 Notifications

- **Push messages** : Edge Function `send-push-notification` envoie vers Expo Push avec secret webhook (`PUSH_WEBHOOK_SECRET`).
- **Push appels** : Edge Function `send-call-notification`, mode standard actif, data-only/full-screen intent désactivé par défaut.
- **Client** : `usePushNotifications` gère l'enregistrement du token, le routage vers chat/appel, le nettoyage au retour au premier plan.

### 9.4 Base de données / RLS

- Tables principales : `messages`, `conversations`, `conversation_members`, `friendships`, `calls`, `profiles`, `user_settings`, `user_presence`, `blocked_users`, `reports`.
- RLS activée sur toutes les tables sensibles. Politiques restrictives sur `calls`, `messages`, `friendships`.
- Trigger `protect_call_identity` empêche la modification des champs d'identité d'un appel.

### 9.5 Secrets / Configuration

Les variables sensibles suivantes sont référencées mais leurs valeurs ne sont pas affichées dans ce rapport (présence uniquement) :
- `.env.example` : `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEYS`, `SUPABASE_SECRET_KEYS`, `PUSH_WEBHOOK_SECRET`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `GOOGLE_SERVICES_JSON`.
- `app.json` : `eas.projectId`, Sentry org/project.
- `src/lib/supabase.ts` : lit `EXPO_PUBLIC_SUPABASE_URL` et `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.

---

## 10. Conclusion

Yacu dispose d'une base technique solide pour une application de messagerie et d'appels privés audio/vidéo. Les flux critiques (auth, chat, amitiés, appels 1-to-1, notifications push) sont fonctionnels, sécurisés côté base et partiellement testés.

Les principaux freins à une production publique sont :
1. La dette autour du schéma de base de données (`000_full_schema.sql` vs migrations).
2. L'absence complète de la fonctionnalité News/Feed si elle reste dans le scope produit.
3. L'appel de groupe : backend préparé mais frontend inexistant.
4. La couverture de tests très faible sur les services de média/fichier.
5. iOS CallKit et web calling non implémentés.

Pour une beta Android ciblée (chat + appels privés), le projet est viable sous réserve de valider physiquement les scénarios notifications / appels listés dans `docs/audit-evolution.md`.

---

*Audit réalisé en lecture seule — aucune modification n'a été apportée au dépôt.*
