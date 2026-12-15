# Configuration Sentry — Yacu

Date : 15 décembre 2026
Point d'audit : P3-2

---

## 1. Package installé

```bash
npx expo install @sentry/react-native
```

Version installée : `~8.28.1` (résolue par `npx expo install`).

Le plugin Expo a été ajouté dans `app.json` :

```json
[
  "@sentry/react-native/expo",
  {
    "organization": "sentry-org",
    "project": "yacu-mobile",
    "url": "https://sentry.io/"
  }
]
```

Ces valeurs sont des placeholders. L'upload automatique des sourcemaps est
**désactivé** tant que le vrai `authToken` n'est pas configuré dans
`eas.json` (voir section 3).

---

## 2. Initialisation côté client

Fichier : `src/app/_layout.tsx`

Sentry est initialisé **uniquement hors mode développement** et si le DSN est
présent :

```tsx
const sentryDsn = process.env.EXPO_PUBLIC_SENTRY_DSN;

if (!__DEV__ && sentryDsn) {
  Sentry.init({
    dsn: sentryDsn,
    debug: false,
    tracesSampleRate: 0.1,
    profilesSampleRate: 0.1,
    enableNative: Platform.OS !== 'web',
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0,
  });
}
```

- `__DEV__` : en mode Expo CLI local, Sentry ne capture rien.
- `EXPO_PUBLIC_SENTRY_DSN` : variable d'environnement publique, présente dans
  `.env` localement et dans les **EAS Environment Variables** pour les builds.

---

## 3. DSN : où le mettre

### Local / développement

Ajouter dans `.env` à la racine du projet :

```env
EXPO_PUBLIC_SENTRY_DSN=https://<clef>@sentry.io/<projet>
```

Ne jamais commiter `.env` (déjà dans `.gitignore`).

### Production / builds EAS

Dans le dashboard EAS (ou via CLI) :

1. Aller sur https://expo.dev/accounts/[compte]/projects/Yacu/environment-variables.
2. Ajouter une variable d'environnement :
   - Name : `EXPO_PUBLIC_SENTRY_DSN`
   - Value : `https://<clef>@sentry.io/<projet>`
   - Environments : `production` (et `preview` si besoin)
   - Visibility : **Encrypted** (secret)
3. Reconstruire le build pour que la variable soit embarquée.

### Sourcemaps (optionnel, recommandé pour la prod publique)

Pour uploader automatiquement les sourcemaps lors du build EAS, ajouter dans
`eas.json` :

```json
{
  "build": {
    "production": {
      "env": {
        "SENTRY_AUTH_TOKEN": "${process.env.SENTRY_AUTH_TOKEN}"
      }
    }
  }
}
```

Et ajouter `authToken` au plugin Sentry dans `app.json`. Le token Sentry doit
être configuré comme secret EAS (`SENTRY_AUTH_TOKEN`), pas dans le repo.

---

## 4. Création du projet Sentry

1. Se connecter à https://sentry.io (ou instance self-hosted).
2. Créer un nouveau projet :
   - Platform : **React Native**
   - Name : `yacu-mobile`
   - Organization : celle de l'équipe
3. Copier le **DSN** affiché à l'étape "Configure SDK".
4. Coller le DSN dans `.env` (local) et dans EAS Secrets (production).

---

## 5. Breadcrumbs configurés

### Navigation

`src/app/_layout.tsx` contient un composant `NavigationBreadcrumb` qui appelle
`Sentry.addBreadcrumb` à chaque changement de `usePathname()`.

### États d'appel

`src/features/calls/hooks/useCallStatus.ts` ajoute un breadcrumb à chaque
changement de statut d'appel (`ringing`, `accepted`, `ended`, etc.).

Aucune logique métier n'est modifiée par ces breadcrumbs.

---

## 6. Vérifier qu'un événement test arrive

### En local (simulation d'un build de production)

1. S'assurer que `EXPO_PUBLIC_SENTRY_DSN` est défini.
2. Forcer temporairement `__DEV__ = false` dans `src/app/_layout.tsx` **uniquement
   pour le test**, ou créer un bouton débogage temporaire :

```tsx
Sentry.captureException(new Error('Test Sentry Yacu'));
```

3. Vérifier dans le dashboard Sentry que l'erreur apparaît dans "Issues".

### Sur un build de développement EAS

1. Créer un build de développement avec la variable `EXPO_PUBLIC_SENTRY_DSN`.
2. Lancer l'application sur un device.
3. Déclencher une erreur test (par exemple via un bouton caché ou une
   navigation vers une route inexistante).
4. Attendre quelques secondes, puis vérifier dans Sentry.

### Sur Android

Les événements natifs (crash JNI, ANR) nécessitent un build de développement
ou un APK/AAB. En mode Expo Go, seuls les erreurs JavaScript sont capturés.

---

## 7. Limites actuelles

- Pas d'upload automatique des sourcemaps (authToken Sentry non configuré).
- Session Replay et Profiling désactivés (`replays*`, `profilesSampleRate` à 0).
- `tracesSampleRate` à 10 % pour limiter le volume en phase beta.
- Web : Sentry est désactivé car `enableNative: false` et Expo Web n'est pas
  la cible prioritaire.
