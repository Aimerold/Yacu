import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import {
  AndroidImportance,
  AndroidNotificationVisibility,
  clearLastNotificationResponseAsync,
  getExpoPushTokenAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
} from 'expo-notifications';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { getActiveConversationId } from '@/lib/active-conversation';
import { supabase } from '@/lib/supabase';

/** Version du canal Messages. Changée car Android fige les propriétés du canal
 *  après sa création ; sans changer l'ID, l'ancien canal avec le son
 *  incorrect resterait en cache sur les appareils déjà installés. */
export const ANDROID_MESSAGES_CHANNEL_ID = 'messages_v2';
export const ANDROID_CALLS_CHANNEL_ID = 'calls';

const TOKEN_STORAGE_KEY = 'yacu.expo_push_token';

function getProjectId(): string {
  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ??
    Constants.easConfig?.projectId;

  if (!projectId) {
    throw new Error(
      'EAS projectId introuvable : vérifie extra.eas.projectId dans app.json.'
    );
  }

  return projectId;
}

/**
 * Configure le handler global des notifications reçues au premier plan.
 * - Supprime entièrement l'intrusion des notifications d'appel entrant
 *   au premier plan (pas de bannière, pas de liste, pas de son) : l'appel
 *   est déjà signalé par `IncomingCallModal` avec son propre ringtone.
 * - Cache la bannière des messages si l'utilisateur est déjà dans la
 *   conversation concernée.
 * - Autorise son, badge et liste pour les autres cas.
 *
 * Cette fonction est purement technique : elle ne démarre aucun listener de
 * réponse ni d'enregistrement de token. Le hook `usePushNotifications` reste
 * le seul responsable de ces comportements.
 */
export async function initializeNotifications(): Promise<void> {
  if (Platform.OS === 'web') return;

  await createAndroidChannels();

  setNotificationHandler({
    handleNotification: async (notification) => {
      const data = notification.request.content.data as
        | { conversationId?: unknown; type?: unknown }
        | null
        | undefined;

      const type = data?.type;

      if (type === 'incoming_call') {
        return {
          shouldShowBanner: false,
          shouldShowList: false,
          shouldPlaySound: false,
          shouldSetBadge: true,
        };
      }

      const inOpenConversation =
        type === 'message' &&
        typeof data?.conversationId === 'string' &&
        data.conversationId === getActiveConversationId();

      return {
        shouldShowBanner: !inOpenConversation,
        shouldShowList: !inOpenConversation,
        shouldPlaySound: true,
        shouldSetBadge: true,
      };
    },
  });
}

async function createAndroidChannels(): Promise<void> {
  if (Platform.OS !== 'android') return;

  await setNotificationChannelAsync(ANDROID_MESSAGES_CHANNEL_ID, {
    name: 'Messages',
    description: 'Notifications des nouveaux messages Yacu',
    importance: AndroidImportance.HIGH,
    // Pas de propriété sound : on utilise le son système par défaut.
    vibrationPattern: [0, 250, 250, 250],
    lightColor: '#FF8A32',
  });

  await setNotificationChannelAsync(ANDROID_CALLS_CHANNEL_ID, {
    name: 'Incoming calls',
    importance: AndroidImportance.MAX,
    sound: 'ringtone',
    vibrationPattern: [0, 1000, 500, 1000, 500, 1000],
    lightColor: '#FF7900',
    enableVibrate: true,
    bypassDnd: true,
    lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
    showBadge: true,
  });
}

async function requestNotificationPermissions(): Promise<boolean> {
  if (Platform.OS === 'web') return false;

  const { status: existingStatus } = await getPermissionsAsync();

  let finalStatus = existingStatus;

  if (existingStatus !== 'granted') {
    const { status } = await requestPermissionsAsync();
    finalStatus = status;
  }

  return finalStatus === 'granted';
}

/**
 * Demande les permissions et récupère le token Expo Push.
 * Retourne `null` si les permissions sont refusées ou si le token est
 * impossible à obtenir (émulateur Android sans Google Play, etc.).
 * Ne lance plus d'erreur sur simulateur iOS (supporté depuis iOS 16/Xcode 14).
 *
 * Cette fonction est le seul endroit où les permissions sont demandées.
 */
export async function registerForPushNotificationsAsync(): Promise<
  string | null
> {
  if (Platform.OS === 'web') return null;

  const granted = await requestNotificationPermissions();
  if (!granted) return null;

  // Sur Android, un canal doit exister avant de demander le token (Android 13+).
  // Sur iOS, cette étape est un no-op.

  if (Platform.OS === 'android' && !Device.isDevice) {
    console.warn(
      '[Yacu Notifications] ExpoPushToken nécessite un appareil Android physique ou un émulateur avec Google Play services.'
    );
    return null;
  }

  try {
    const token = (
      await getExpoPushTokenAsync({
        projectId: getProjectId(),
      })
    ).data;

    return token;
  } catch (error) {
    const message =
      error instanceof Error ? error.message : String(error);

    if (/firebase|fcm/i.test(message)) {
      console.error(
        '[Yacu Notifications] La configuration FCM manque dans ce build (google-services.json). Ajoute-la puis reconstruis le build de développement.'
      );
    } else {
      console.error(
        '[Yacu Notifications] Impossible d\'obtenir le token push :',
        message
      );
    }

    return null;
  }
}

/**
 * Enregistre ou remplace un token Expo Push pour l'utilisateur connecté.
 * Utilise `auth.uid()` côté serveur via la RLS, pas le paramètre userId.
 */
export async function savePushToken(
  _userId: string,
  expoPushToken: string
): Promise<void> {
  if (!expoPushToken) return;

  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) {
    throw new Error('Session expired. Unable to register the push token.');
  }

  const { error } = await supabase.rpc('register_push_token', {
    p_token: expoPushToken,
    p_platform: Platform.OS === 'ios' ? 'ios' : 'android',
  });

  if (error) {
    console.error(
      '[Yacu Notifications] Erreur lors de l\'enregistrement du jeton :',
      {
        code: error.code,
        message: error.message,
        details: error.details,
        hint: error.hint,
      }
    );

    throw new Error(error.message);
  }
}

export async function deletePushToken(
  expoPushToken: string
): Promise<void> {
  const { error } = await supabase
    .from('push_tokens')
    .delete()
    .eq('token', expoPushToken);

  if (error) {
    throw new Error(error.message);
  }
}

export async function getStoredPushToken(): Promise<string | null> {
  return AsyncStorage.getItem(TOKEN_STORAGE_KEY).catch(() => null);
}

/**
 * Supprime le token distant et local s'il ne correspond plus à celui stocké,
 * puis enregistre le nouveau. Évite les doublons lors d'un changement de token.
 */
export async function replacePushToken(newToken: string): Promise<void> {
  const previous = await getStoredPushToken();

  if (previous && previous !== newToken) {
    await deletePushToken(previous).catch(() => undefined);
  }

  await savePushToken('', newToken);
  await AsyncStorage.setItem(TOKEN_STORAGE_KEY, newToken).catch(
    () => undefined
  );
}

/**
 * Enregistre un nouveau token, en supprimant l'ancien stocké localement s'il
 * a changé. Met à jour le stockage local de manière atomique.
 */
export async function registerAndSavePushToken(): Promise<void> {
  const token = await registerForPushNotificationsAsync();

  if (!token) return;

  await replacePushToken(token);
}

/**
 * Supprime le token stocké localement côté serveur, puis efface le stockage
 * local. Utilisé lors de la déconnexion de l'appareil courant.
 */
export async function unregisterStoredPushToken(): Promise<void> {
  try {
    const token = await getStoredPushToken();

    if (!token) {
      return;
    }

    await deletePushToken(token);
    await AsyncStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch (error) {
    console.error(
      '[Yacu Notifications] Impossible de supprimer le token enregistré :',
      error
    );
  }
}

export type NotificationData = {
  type?: unknown;
  callId?: unknown;
  conversationId?: unknown;
};

/**
 * Extrait et valide les données utiles d'une notification.
 * Retourne `null` si les données sont invalides ou absentes.
 */
export function parseNotificationData(
  data: unknown
): NotificationData | null {
  if (typeof data !== 'object' || data === null) {
    return null;
  }

  const typed = data as Record<string, unknown>;

  return {
    type: typed.type,
    callId: typed.callId,
    conversationId: typed.conversationId,
  };
}

/**
 * Configure l'écoute des réponses aux notifications.
 * Retourne une fonction de nettoyage. Le routage est laissé au consommateur
 * (le hook `usePushNotifications`) pour centraliser la navigation.
 */
export async function addNotificationResponseListener(
  handler: (data: NotificationData | null) => void
): Promise<() => void> {
  if (Platform.OS === 'web') {
    return () => undefined;
  }

  const subscription =
    Notifications.addNotificationResponseReceivedListener((response) => {
      const data = parseNotificationData(
        response.notification.request.content.data
      );

      handler(data);
    });

  return () => subscription.remove();
}

/**
 * Récupère la dernière réponse à une notification (par exemple si l'app a
 * été ouverte depuis une notification).
 */
export async function getLastNotificationResponse(): Promise<NotificationData | null> {
  if (Platform.OS === 'web') return null;

  const response =
    await Notifications.getLastNotificationResponseAsync();

  return parseNotificationData(response?.notification.request.content.data);
}

/**
 * Efface la dernière réponse à une notification après qu'elle a été traitée.
 * Cela évite de la re-router si le listener de réponse est également déclenché
 * au démarrage à froid.
 */
export async function clearLastNotificationResponse(): Promise<void> {
  if (Platform.OS === 'web') return;

  try {
    await clearLastNotificationResponseAsync();
  } catch (error) {
    console.warn(
      '[Yacu Notifications] Impossible d\'effacer la dernière réponse :',
      error
    );
  }
}

/**
 * Supprime les notifications présentées correspondant à une conversation.
 * Utilisé quand l'utilisateur ouvre la conversation concernée.
 *
 * Ne supprime jamais les notifications des autres conversations.
 */
export async function dismissNotificationsByConversationId(
  conversationId: string
): Promise<void> {
  if (Platform.OS === 'web') return;

  try {
    const presented = await Notifications.getPresentedNotificationsAsync();

    for (const notification of presented) {
      const data = parseNotificationData(
        notification.request.content.data
      );

      if (
        data?.type === 'message' &&
        data.conversationId === conversationId
      ) {
        await Notifications.dismissNotificationAsync(
          notification.request.identifier
        );
      }
    }
  } catch (error) {
    console.warn(
      '[Yacu Notifications] Impossible de supprimer les notifications de la conversation :',
      error
    );
  }
}

/**
 * Supprime les notifications présentées correspondant à un appel entrant.
 * Utilisé quand l'appel n'est plus en attente (accepté, refusé, terminé,
 * manqué, annulé...).
 *
 * Ne supprime jamais les notifications d'autres appels.
 */
export async function dismissNotificationsByCallId(
  callId: string
): Promise<void> {
  if (Platform.OS === 'web') return;

  try {
    const presented = await Notifications.getPresentedNotificationsAsync();

    for (const notification of presented) {
      const data = parseNotificationData(
        notification.request.content.data
      );

      if (
        data?.type === 'incoming_call' &&
        data.callId === callId
      ) {
        await Notifications.dismissNotificationAsync(
          notification.request.identifier
        );
      }
    }
  } catch (error) {
    console.warn(
      '[Yacu Notifications] Impossible de supprimer les notifications de l appel :',
      error
    );
  }
}
