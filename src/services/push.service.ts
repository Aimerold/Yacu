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
    projectId: '8ecacae9-06fd-4fd5-84cd-58a99acf62ee',
  });
  const token = tokenResponse.data;

  if (!token) return;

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

  if (Platform.OS === 'android') {
    //  CANAL POUR LES APPELS (avec ton son personnalisé)
    await Notifications.setNotificationChannelAsync('calls', {
      name: 'Appels entrants',
      importance: Notifications.AndroidImportance.MAX,
      sound: 'ringtone', // 👈 Utilise ton fichier ringtone.mp3
      vibrationPattern: [0, 1000, 500, 1000, 500, 1000],
      lightColor: '#FF7900',
      enableVibrate: true,
      bypassDnd: true,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      showBadge: true,
    });

    //  CANAL POUR LES MESSAGES (son par défaut, moins agressif)
    await Notifications.setNotificationChannelAsync('messages', {
      name: 'Messages',
      importance: Notifications.AndroidImportance.HIGH,
      sound: 'default',
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#FF7900',
    });
  }

  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });

  const subscription = Notifications.addNotificationResponseReceivedListener(
    (response) => {
      const data = response.notification.request.content.data as
        | {
            type?: string;
            callId?: string;
            conversationId?: string;
          }
        | undefined;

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





