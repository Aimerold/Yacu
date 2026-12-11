import {
  initializeNotifications,
  registerAndSavePushToken,
  replacePushToken,
} from '@/lib/notifications';
import { useUserSettings } from '@/hooks/useUserSettings';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { Platform } from 'react-native';

const LAST_HANDLED_KEY = 'yacu.last_notification_response_id';

type NotificationResponse =
  import('expo-notifications').NotificationResponse;

type NotificationsModule = typeof import('expo-notifications');

/**
 * Écoute les push tokens (Android et iOS) et enregistre immédiatement
 * le nouveau token si celui-ci change pendant l'exécution de l'application.
 */
export function usePushNotifications(): void {
  const router = useRouter();
  const { settings } = useUserSettings();
  const enabled = settings?.push_notifications_enabled ?? true;
  const registeringRef = useRef(false);

  useEffect(() => {
    if (Platform.OS === 'web' || !enabled) return;

    let mounted = true;

    async function setup() {
      await initializeNotifications();

      if (!mounted) return;

      if (registeringRef.current) return;
      registeringRef.current = true;

      try {
        await registerAndSavePushToken();
      } finally {
        registeringRef.current = false;
      }
    }

    void setup();

    return () => {
      mounted = false;
    };
  }, [enabled]);

  useEffect(() => {
    if (Platform.OS === 'web' || !enabled) return;

    let subscription: { remove: () => void } | null = null;
    let active = true;

    async function listenTokenChanges() {
      const Notifications: NotificationsModule =
        await import('expo-notifications');

      if (!active) return;

      subscription = Notifications.addPushTokenListener((token) => {
        if (token.data) {
          void replacePushToken(token.data);
        }
      });
    }

    void listenTokenChanges();

    return () => {
      active = false;
      subscription?.remove();
    };
  }, [enabled]);

  const openFromResponse = useCallback(
    async (
      response: NotificationResponse | null | undefined
    ) => {
      if (!response) return;

      const data = response.notification.request.content
        .data as
        | { conversationId?: unknown }
        | null
        | undefined;

      if (typeof data?.conversationId !== 'string') {
        return;
      }

      const id = response.notification.request.identifier;
      const last = await AsyncStorage.getItem(
        LAST_HANDLED_KEY
      ).catch(() => null);

      if (last === id) return;

      await AsyncStorage.setItem(LAST_HANDLED_KEY, id).catch(
        () => undefined
      );

      router.push({
        pathname: '/chat/[conversationId]',
        params: { conversationId: data.conversationId },
      });
    },
    [router]
  );

  useEffect(() => {
    if (Platform.OS === 'web') return;

    let active = true;

    async function checkLastResponse() {
      const Notifications =
        await import('expo-notifications');

      const response =
        await Notifications.getLastNotificationResponseAsync();

      if (active) {
        await openFromResponse(response);
      }
    }

    void checkLastResponse();

    return () => {
      active = false;
    };
  }, [openFromResponse]);
}
