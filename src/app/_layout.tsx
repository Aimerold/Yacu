import { registerGlobals } from '@livekit/react-native';
import { Stack, usePathname } from 'expo-router';
import * as Sentry from '@sentry/react-native';
import { Platform } from 'react-native';

// LiveKit recommande d'appeler registerGlobals() une seule fois au démarrage
// de l'application, avant toute utilisation de WebRTC. Ce polyfill est
// réservé aux plateformes natives (iOS/Android) car le Web fournit déjà
// les API WebRTC natives.
if (Platform.OS !== 'web') {
  registerGlobals();
}

// Initialisation de Sentry uniquement en production (build de développement
// ou release). En mode `__DEV__`, les erreurs locales ne doivent pas polluer
// le projet Sentry.
const sentryDsn = process.env.EXPO_PUBLIC_SENTRY_DSN;

if (!__DEV__ && sentryDsn) {
  Sentry.init({
    dsn: sentryDsn,
    debug: false,
    tracesSampleRate: 0.1,
    profilesSampleRate: 0.1,
    enableNative: Platform.OS !== 'web',
    // Les replays sont désactivés pour ne pas peser sur la bande passante
    // ni la batterie en phase beta.
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0,
  });
}

function NavigationBreadcrumb() {
  const pathname = usePathname();

  // Ajoute un breadcrumb de navigation à chaque changement de route.
  // Cela n'a aucun effet sur la logique métier ni sur le rendu.
  if (!__DEV__ && sentryDsn) {
    Sentry.addBreadcrumb({
      category: 'navigation',
      message: `Navigation vers ${pathname}`,
      level: 'info',
    });
  }

  return null;
}

function RootLayoutContent() {
  return (
    <>
      <NavigationBreadcrumb />
      <Stack screenOptions={{ headerShown: false }} />
    </>
  );
}

export default RootLayoutContent;
