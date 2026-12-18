import { Stack, usePathname } from 'expo-router';
import * as Sentry from '@sentry/react-native';
import { LogLevel, setLogLevel } from 'livekit-client';
import { Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

// LiveKit : registerGlobals est exécuté uniquement côté natif via un import
// dynamique. L'import statique de '@livekit/react-native' entraîne le
// chargement de '@livekit/react-native-webrtc' qui appelle requireNativeComponent,
// ce qui échoue pendant le SSR web car React Native web ne fournit pas cette
// fonction.
if (Platform.OS !== 'web') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@livekit/react-native').registerGlobals();
}

// Réduire le niveau de log de LiveKit en production. En développement, on
// conserve le niveau debug pour faciliter le diagnostic.
setLogLevel(__DEV__ ? LogLevel.debug : LogLevel.warn);

// Background task des appels entrants : uniquement côté natif.
if (Platform.OS !== 'web') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@/lib/background-call');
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
    <SafeAreaProvider>
      <NavigationBreadcrumb />
      <Stack screenOptions={{ headerShown: false }} />
    </SafeAreaProvider>
  );
}

export default RootLayoutContent;
