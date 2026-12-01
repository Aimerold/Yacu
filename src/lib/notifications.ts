import { getActiveConversationId } from '@/lib/active-conversation';
import { supabase } from '@/lib/supabase';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { Platform } from 'react-native';

type NotificationsModule = typeof import('expo-notifications');

export const ANDROID_MESSAGES_CHANNEL_ID = 'messages';

const TOKEN_STORAGE_KEY = 'yacu.expo_push_token';

let notificationsModule: NotificationsModule | null = null;

async function getNotifications(): Promise<NotificationsModule> {
  if (!notificationsModule) {
    notificationsModule = await import('expo-notifications');
  }

  return notificationsModule;
}

export async function initializeNotifications(): Promise<void> {
  if (Platform.OS === 'web') return;

  const Notifications = await getNotifications();

  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const data = notification.request.content.data as
        | { conversationId?: unknown }
        | null
        | undefined;

      const inOpenConversation =
        typeof data?.conversationId === 'string' &&
        data.conversationId === getActiveConversationId();

      return {
        shouldShowBanner: !inOpenConversation,
        shouldShowList: !inOpenConversation,
        shouldPlaySound: !inOpenConversation,
        shouldSetBadge: false,
      };
    },
  });
}

export async function registerForPushNotificationsAsync(): Promise<
  string | null
> {
  if (Platform.OS !== 'android') {
    return null;
  }

  if (!Device.isDevice) {
    throw new Error(
      'Les notifications push nécessitent un appareil physique.'
    );
  }

  const Notifications = await getNotifications();
  const { AndroidImportance } = await import('expo-notifications');

  await Notifications.setNotificationChannelAsync(
    ANDROID_MESSAGES_CHANNEL_ID,
    {
      name: 'Messages',
      description: 'Notifications des nouveaux messages Yacu',
      importance: AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#FF8A32',
    }
  );

  const { status: existingStatus } =
    await Notifications.getPermissionsAsync();

  let finalStatus = existingStatus;

  if (existingStatus !== 'granted') {
    const { status } =
      await Notifications.requestPermissionsAsync();

    finalStatus = status;
  }

  if (finalStatus !== 'granted') {
    return null;
  }

  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ??
    Constants.easConfig?.projectId;

  if (!projectId) {
    throw new Error(
      'EAS projectId introuvable : vérifie extra.eas.projectId dans app.json.'
    );
  }

  try {
    const token = await Notifications.getExpoPushTokenAsync({
      projectId,
    });

    await AsyncStorage.setItem(
      TOKEN_STORAGE_KEY,
      token.data
    ).catch(() => undefined);

    return token.data;
  } catch (error) {
    const message =
      error instanceof Error ? error.message : String(error);

    if (/firebase|fcm/i.test(message)) {
      console.error(
        '[Yacu Notifications] La configuration FCM manque dans ce build (google-services.json). Ajoute-la puis reconstruis le build de développement.'
      );
    }

    throw error;
  }
}

export async function savePushToken(
  _userId: string,
  expoPushToken: string
): Promise<void> {
  const { error } = await supabase.rpc(
    'register_device_token',
    {
      p_token: expoPushToken,
      p_platform: 'android',
    }
  );

  if (error) {
    console.error(
      '[Yacu Notifications] Erreur lors de l’enregistrement du jeton :',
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
  if (Platform.OS !== 'android') {
    return 'unsupported';
  }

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
    const token = await AsyncStorage.getItem(
      TOKEN_STORAGE_KEY
    );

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

export async function addNotificationListeners(
  onReceived: (
    notification: import('expo-notifications').Notification
  ) => void,
  onResponse: (
    response: import('expo-notifications').NotificationResponse
  ) => void
): Promise<() => void> {
  if (Platform.OS === 'web') {
    return () => undefined;
  }

  const Notifications = await getNotifications();

  const receivedSubscription =
    Notifications.addNotificationReceivedListener(onReceived);

  const responseSubscription =
    Notifications.addNotificationResponseReceivedListener(
      onResponse
    );

  return () => {
    receivedSubscription.remove();
    responseSubscription.remove();
  };
}