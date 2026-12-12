

import { getActiveConversationId } from '@/lib/active-conversation';
import { supabase } from '@/lib/supabase';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { router } from 'expo-router';
import { Platform } from 'react-native';

type NotificationsModule = typeof import('expo-notifications');

export const ANDROID_MESSAGES_CHANNEL_ID = 'messages';
export const ANDROID_CALLS_CHANNEL_ID = 'calls';

const TOKEN_STORAGE_KEY = 'yacu.expo_push_token';

let notificationsModule: NotificationsModule | null = null;

async function getNotifications(): Promise<NotificationsModule> {
  if (!notificationsModule) {
    notificationsModule = await import('expo-notifications');
  }

  return notificationsModule;
}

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
 * - Cache la bannière si l'utilisateur est déjà dans la conversation concernée.
 * - Autorise son, badge et liste pour les autres cas.
 */
export async function initializeNotifications(): Promise<void> {
  if (Platform.OS === 'web') return;

  const Notifications = await getNotifications();

  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const data = notification.request.content.data as
        | { conversationId?: unknown; type?: unknown }
        | null
        | undefined;

      const inOpenConversation =
        data?.type === 'message' &&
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

  const Notifications = await getNotifications();

  await Notifications.setNotificationChannelAsync(
    ANDROID_MESSAGES_CHANNEL_ID,
    {
      name: 'Messages',
      description: 'Notifications des nouveaux messages Yacu',
      importance: Notifications.AndroidImportance.HIGH,
      sound: 'undefined',
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#FF8A32',
    }
  );

  await Notifications.setNotificationChannelAsync(ANDROID_CALLS_CHANNEL_ID, {
    name: 'Appels entrants',
    importance: Notifications.AndroidImportance.MAX,
    sound: 'ringtone',
    vibrationPattern: [0, 1000, 500, 1000, 500, 1000],
    lightColor: '#FF7900',
    enableVibrate: true,
    bypassDnd: true,
    lockscreenVisibility:
      Notifications.AndroidNotificationVisibility.PUBLIC,
    showBadge: true,
  });
}

async function requestNotificationPermissions(): Promise<boolean> {
  if (Platform.OS === 'web') return false;

  const Notifications = await getNotifications();

  const { status: existingStatus } =
    await Notifications.getPermissionsAsync();

  let finalStatus = existingStatus;

  if (existingStatus !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }

  return finalStatus === 'granted';
}

/**
 * Demande les permissions et récupère le token Expo Push.
 * Retourne `null` si les permissions sont refusées ou si le token est
 * impossible à obtenir (émulateur Android sans Google Play, etc.).
 * Ne lance plus d'erreur sur simulateur iOS (supporté depuis iOS 16/Xcode 14).
 */
export async function registerForPushNotificationsAsync(): Promise<
  string | null
> {
  if (Platform.OS === 'web') return null;

  await createAndroidChannels();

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
    const Notifications = await getNotifications();
    const token = (
      await Notifications.getExpoPushTokenAsync({
        projectId: getProjectId(),
      })
    ).data;

    await AsyncStorage.setItem(TOKEN_STORAGE_KEY, token).catch(
      () => undefined
    );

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

export async function savePushToken(
  _userId: string,
  expoPushToken: string
): Promise<void> {
  if (!expoPushToken) return;

  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user.id;

  if (!userId) {
    throw new Error('Session invalide pour enregistrer le token push.');
  }

  const { error } = await supabase.from('push_tokens').upsert(
    {
      user_id: userId,
      token: expoPushToken,
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
    },
    { onConflict: 'token' }
  );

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

export type PushRegistrationResult =
  | 'registered'
  | 'unsupported'
  | 'denied'
  | 'error';

export async function registerAndSavePushToken(): Promise<PushRegistrationResult> {
  try {
    const token = await registerForPushNotificationsAsync();

    if (!token) {
      return 'denied';
    }

    await savePushToken('', token);

    return 'registered';
  } catch (error) {
    console.error(
      '[Yacu Notifications] Enregistrement du token échoué :',
      error
    );

    return 'error';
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

export async function unregisterStoredPushToken(): Promise<void> {
  try {
    const token = await AsyncStorage.getItem(TOKEN_STORAGE_KEY);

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

/** Ouvre l'écran approprié lors d'une interaction avec une notification. */
function handleNotificationResponse(
  response: import('expo-notifications').NotificationResponse
): void {
  const data = response.notification.request.content.data as
    | {
        type?: string;
        callId?: string;
        conversationId?: string;
      }
    | undefined;

  if (!data) return;

  if (
    data.type === 'incoming_call' &&
    typeof data.callId === 'string' &&
    typeof data.conversationId === 'string'
  ) {
    router.push({
      pathname: '/(app)/call/[callId]',
      params: {
        callId: data.callId,
        conversationId: data.conversationId,
      },
    });
    return;
  }

  if (
    data.type === 'message' &&
    typeof data.conversationId === 'string'
  ) {
    router.push({
      pathname: '/(app)/chat/[conversationId]',
      params: { conversationId: data.conversationId },
    });
  }
}

/** Configure l'écoute des réponses aux notifications. */
export async function addNotificationResponseListener(): Promise<
  () => void
> {
  if (Platform.OS === 'web') {
    return () => undefined;
  }

  const Notifications = await getNotifications();

  const subscription =
    Notifications.addNotificationResponseReceivedListener(
      handleNotificationResponse
    );

  return () => subscription.remove();
}

export async function getStoredPushToken(): Promise<string | null> {
  return AsyncStorage.getItem(TOKEN_STORAGE_KEY).catch(() => null);
}

/**
 * Supprime le token distant s'il ne correspond plus à celui stocké localement,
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


