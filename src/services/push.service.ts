import { supabase } from '@/lib/supabase';
import { router } from 'expo-router';
import { Platform } from 'react-native';

type NotificationsModule = typeof import('expo-notifications');

let notificationsModule: NotificationsModule | null = null;

async function getNotifications(): Promise<NotificationsModule> {
  if (!notificationsModule) {
    notificationsModule = await import('expo-notifications');
  }
  return notificationsModule;
}

export async function registerPushToken(): Promise<void> {
  const Notifications = await getNotifications();
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user.id;

  if (!userId) return;

  const settings = await Notifications.requestPermissionsAsync();
  if (!settings.granted) return;

  const tokenResponse = await Notifications.getExpoPushTokenAsync({
    projectId: '8ecacae9-06fd-4fd5-84cd-58a99acf62ee', // Ton projectId EAS
  });
  const token = tokenResponse.data;

  if (!token) return;

  // ✅ Utilisation de ta table push_tokens
  await supabase
    .from('push_tokens')
    .upsert(
      {
        user_id: userId,
        token,
        platform: Platform.OS === 'ios' ? 'ios' : 'android',
      },
      {
        onConflict: 'token',
      }
    );
}

export async function configurePushNotifications(): Promise<() => void> {
  if (Platform.OS === 'web') {
    return () => undefined;
  }

  const Notifications = await getNotifications();

  // 1. Créer les canaux Android (pour le son et la vibration des appels)
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('calls', {
      name: 'Appels entrants',
      importance: Notifications.AndroidImportance.MAX,
      sound: 'default', // Utilise la sonnerie par défaut
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#FF7900',
    });

    await Notifications.setNotificationChannelAsync('messages', {
      name: 'Messages',
      importance: Notifications.AndroidImportance.HIGH,
      sound: 'default',
    });
  }

  // 2. Configurer l'affichage des notifications
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });

  // 3. Écouter le clic sur une notification
  const subscription = Notifications.addNotificationResponseReceivedListener(
    (response) => {
      const data = response.notification.request.content.data as
        | {
            type?: string;
            callId?: string;
            conversationId?: string;
          }
        | undefined;

      // ✅ On garde 'incoming_call' comme dans ton ancien code
      if (
        data?.type === 'incoming_call' &&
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
      }

      // Redirection pour les messages
      if (data?.type === 'message' && typeof data.conversationId === 'string') {
        router.push({
          pathname: '/(app)/chat/[conversationId]',
          params: { conversationId: data.conversationId },
        });
      }
    }
  );

  return () => {
    subscription.remove();
  };
}


