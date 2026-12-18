import { Platform } from 'react-native';

import type {
  FullScreenCallNativeModule,
  IncomingCallNotificationData,
} from '@modules/full-screen-call';

/**
 * Helper pour afficher une notification plein écran lors d'un appel entrant.
 *
 * Sur Android, ce helper délègue au module natif `full-screen-call` qui utilise
 * NotificationCompat.Builder.setFullScreenIntent(true, true).
 *
 * Sur iOS et web, cette fonction est un no-op : l'app affiche la notification
 * standard d'expo-notifications. L'écran d'appel automatique natif iOS nécessite
 * CallKit (P1-5).
 */
let nativeModule: FullScreenCallNativeModule | null = null;

function getNativeModule(): FullScreenCallNativeModule | null {
  if (Platform.OS !== 'android') return null;
  if (nativeModule) return nativeModule;

  try {
    // Import dynamique pour éviter l'exécution de requireNativeModule côté SSR/web.
    const { requireNativeModule } =
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('expo-modules-core');
    nativeModule = (requireNativeModule as typeof import('expo-modules-core').requireNativeModule)<FullScreenCallNativeModule>('FullScreenCall');
  } catch (error) {
    console.warn(
      '[Yacu FullScreenCall] Module natif introuvable : l\'écran plein écran ne sera pas affiché.',
      error
    );
    nativeModule = null;
  }

  return nativeModule;
}

/**
 * Affiche la notification plein écran d'appel entrant si la plateforme le supporte.
 *
 * Le tap sur la notification ouvre l'application via le deep link
 * `yacu://call/{callId}?conversationId={conversationId}`.
 */
export function presentFullScreenIncomingCall(
  data: IncomingCallNotificationData
): void {
  const module = getNativeModule();
  if (!module) return;

  module.presentFullScreenIncomingCall(data);
}

/**
 * Supprime la notification plein écran d'appel entrant affichée par le module
 * natif. Permet d'éviter une double sonnerie avec l'interface React Native.
 */
export function dismissFullScreenIncomingCall(): void {
  const module = getNativeModule();
  if (!module) return;

  module.dismissFullScreenIncomingCall();
}

/**
 * Indique si l'application peut afficher des full-screen intents.
 * Sur Android < 14, retourne true si la permission est déclarée dans le manifeste.
 * Sur Android 14+, retourne true uniquement si l'utilisateur a accordé la permission.
 * Sur iOS/web, retourne false.
 */
export function canUseFullScreenIntent(): boolean {
  const module = getNativeModule();
  if (!module) return false;

  try {
    return module.canUseFullScreenIntent();
  } catch {
    return false;
  }
}

/**
 * Demande la permission USE_FULL_SCREEN_INTENT sur Android 14+.
 * Retourne true si la permission est déjà accordée ou si la demande a abouti.
 * Sur les versions antérieures ou sur iOS/web, retourne true (pas de contrainte).
 */
export async function requestFullScreenIntentPermission(): Promise<boolean> {
  const module = getNativeModule();
  if (!module) return true;

  try {
    return await module.requestFullScreenIntentPermission();
  } catch (error) {
    console.warn(
      '[Yacu FullScreenCall] Impossible de demander la permission full-screen intent :',
      error
    );
    return false;
  }
}

/**
 * Ouvre les paramètres système de l'application. Utile quand la permission
 * USE_FULL_SCREEN_INTENT a été refusée définitivement sur Android 14+.
 */
export function openFullScreenIntentSettings(): void {
  const module = getNativeModule();
  if (!module) return;

  try {
    module.openAppSettings();
  } catch (error) {
    console.warn(
      '[Yacu FullScreenCall] Impossible d\'ouvrir les paramètres système :',
      error
    );
  }
}

/**
 * Vérifie et demande la permission full-screen intent si nécessaire.
 * Si la permission est refusée définitivement, ouvre les paramètres système.
 *
 * Retourne true si l'application peut continuer (permission accordée ou
 * plateforme non concernée).
 */
export async function ensureFullScreenIntentPermission(): Promise<boolean> {
  if (canUseFullScreenIntent()) return true;

  const granted = await requestFullScreenIntentPermission();
  if (granted) return true;

  openFullScreenIntentSettings();
  return false;
}
