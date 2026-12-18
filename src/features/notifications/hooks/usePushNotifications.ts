import { useUserSettings } from '@/hooks/useUserSettings';
import { getActiveConversationId } from '@/lib/active-conversation';
import {
  dismissFullScreenIncomingCall,
  ensureFullScreenIntentPermission,
} from '@/lib/full-screen-call';
import {
  addNotificationResponseListener,
  clearLastNotificationResponse,
  dismissNotificationsByConversationId,
  getLastNotificationResponse,
  initializeNotifications,
  registerAndSavePushToken,
  replacePushToken,
  unregisterStoredPushToken,
  type NotificationData,
} from '@/lib/notifications';
import {
  registerBackgroundIncomingCallTask,
  unregisterBackgroundIncomingCallTask,
} from '@/lib/background-call';
import { supabase } from '@/lib/supabase';
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import {
  useCallback,
  useEffect,
  useRef,
} from 'react';
import { AppState, Platform } from 'react-native';

/**
 * Hook unique de gestion des notifications Push.
 *
 * Responsabilités :
 * - Initialiser le handler de notification (une seule fois).
 * - Enregistrer / remplacer / supprimer le token Expo Push en fonction des
 *   préférences utilisateur et de l'état d'authentification.
 * - Écouter les réponses aux notifications (un seul listener).
 * - Router correctement les notifications vers le chat ou l'écran d'appel.
 *
 * Ce hook doit être monté une seule fois dans la zone authentifiée, par
 * exemple dans `src/app/(app)/_layout.tsx`.
 */
export function usePushNotifications(): void {
  const router = useRouter();
  const { settings } = useUserSettings();
  const enabled = settings?.push_notifications_enabled ?? true;

  const registeringRef = useRef(false);
  const userIdRef = useRef<string | null>(null);
  const lastResponseHandledRef = useRef(false);

  const handleNotificationData = useCallback(
    async (data: NotificationData | null) => {
      if (!data) return;

      const type = data.type;

      if (
        type === 'incoming_call' &&
        typeof data.callId === 'string' &&
        typeof data.conversationId === 'string'
      ) {
        // Fermer l'éventuelle notification full-screen intent native encore
        // affichée avant d'ouvrir l'interface React Native.
        dismissFullScreenIncomingCall();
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
        type === 'message' &&
        typeof data.conversationId === 'string'
      ) {
        router.push({
          pathname: '/(app)/chat/[conversationId]',
          params: { conversationId: data.conversationId },
        });
      }
    },
    [router]
  );

  /**
   * Gère la réception d'une notification push pour un appel entrant sur
   * Android.
   *
   * Lorsque l'application est en arrière-plan ou fermée, le système Android
   * affiche automatiquement la notification du canal "calls" (son + vibration).
   * Le `setFullScreenIntent` du module natif n'est utilisé qu'à la demande
   * explicite de l'utilisateur ou dans des configurations spécifiques ; ici,
   * le tap sur la notification reste le déclencheur principal pour afficher
   * CallScreen.
   *
   * Au premier plan, aucune action n'est entreprise : l'interface est déjà
   * affichée par IncomingCallModal via Supabase Realtime. Déclencher une
   * seconde interface créerait un doublon.
   *
   * Sur iOS/web, ce listener n'est pas actif.
   */
  const handleIncomingCallPush = useCallback(
    async (data: NotificationData | null) => {
      if (!data) return;

      const appState = AppState.currentState;
      const isForeground = appState === 'active';

      if (isForeground) {
        // Au premier plan, IncomingCallModal gère déjà l'affichage.
        return;
      }

      // En arrière-plan ou à froid, la notification native est déjà présentée
      // par le système grâce au canal "calls". L'utilisateur ouvre CallScreen
      // en tapant sur la notification (géré par handleNotificationData).
    },
    []
  );

  // Initialisation du handler global (une seule fois au montage).
  useEffect(() => {
    if (Platform.OS === 'web') return;

    let mounted = true;

    async function setup() {
      // Sur Android, s'assurer que la permission full-screen intent est accordée
      // dès que possible. Sur Android 14+, cela ouvre les paramètres si nécessaire.
      if (Platform.OS === 'android') {
        void ensureFullScreenIntentPermission();
      }

      // Enregistrer le background task qui affiche le full-screen intent natif
      // quand un appel entrant arrive en arrière-plan ou à froid.
      await registerBackgroundIncomingCallTask();

      await initializeNotifications();
      if (!mounted || lastResponseHandledRef.current) return;

      const response = await getLastNotificationResponse();
      if (!mounted || lastResponseHandledRef.current) return;

      if (response) {
        lastResponseHandledRef.current = true;
        await handleNotificationData(response);
        await clearLastNotificationResponse();
      }
    }

    void setup();

    return () => {
      mounted = false;
    };
  }, [handleNotificationData]);

  // Désenregistrer le background task à la destruction du hook (par exemple
  // lors de la déconnexion ou du rechargement en développement).
  useEffect(() => {
    return () => {
      if (Platform.OS === 'web') return;
      void unregisterBackgroundIncomingCallTask();
    };
  }, []);

  const handleNotificationDataRef = useRef(handleNotificationData);
  useEffect(() => {
    handleNotificationDataRef.current = handleNotificationData;
  });

  // Listener de réponses aux notifications (unique).
  useEffect(() => {
    if (Platform.OS === 'web') return;

    let cleanup: (() => void) | undefined;
    let mounted = true;

    async function subscribe() {
      cleanup = await addNotificationResponseListener((data) => {
        if (mounted) {
          void handleNotificationDataRef.current(data);
        }
      });
    }

    void subscribe();

    return () => {
      mounted = false;
      cleanup?.();
    };
  }, []);

  // Listener des notifications reçues sur Android (unique).
  // Permet de différencier premier plan et arrière-plan pour les appels entrants.
  useEffect(() => {
    if (Platform.OS !== 'android') return;

    let mounted = true;

    const subscription = Notifications.addNotificationReceivedListener(
      (event) => {
        if (!mounted) return;

        const data = event.request.content.data as unknown;
        if (typeof data !== 'object' || data === null) return;

        const typed = data as Record<string, unknown>;
        if (typed.type !== 'incoming_call') return;

        void handleIncomingCallPush({
          type: typed.type,
          callId: typed.callId,
          conversationId: typed.conversationId,
        });
      }
    );

    return () => {
      mounted = false;
      subscription.remove();
    };
  }, [handleIncomingCallPush]);

  // Nettoyage des notifications au retour au premier plan quand une
  // conversation est ouverte (utile si les messages ont été lus sur un autre
  // appareil).
  useEffect(() => {
    if (Platform.OS === 'web') return;

    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      const activeId = getActiveConversationId();
      if (activeId) {
        void dismissNotificationsByConversationId(activeId);
      }
    });

    return () => subscription.remove();
  }, []);

  // Gestion des tokens en fonction de l'authentification et des préférences.
  useEffect(() => {
    if (Platform.OS === 'web') return;

    let mounted = true;

    async function syncToken(sessionUserId: string | undefined) {
      if (!mounted) return;

      const userId = sessionUserId ?? null;

      // Si l'utilisateur a changé, on réinitialise la ref pour forcer une
      // nouvelle registration si nécessaire.
      if (userIdRef.current !== userId) {
        userIdRef.current = userId;
      }

      // Pas de session : ne rien faire. La déconnexion gère le nettoyage
      // via unregisterStoredPushToken() dans auth.service.ts.
      if (!userId) {
        return;
      }

      // Notifications désactivées : supprimer le token distant s'il existe.
      if (!enabled) {
        try {
          await unregisterStoredPushToken();
        } catch {
          // On ne bloque pas l'application si la suppression échoue.
        }
        return;
      }

      // Notifications activées : enregistrer le token (une seule fois par
      // effet pour éviter les doubles demandes de permission).
      if (registeringRef.current) return;
      registeringRef.current = true;

      try {
        await registerAndSavePushToken();
      } catch (error) {
        console.error(
          '[Yacu Notifications] Enregistrement du token échoué :',
          error
        );
      } finally {
        registeringRef.current = false;
      }
    }

    // Vérifier l'état initial.
    supabase.auth.getSession().then(({ data }) => {
      void syncToken(data.session?.user.id);
    });

    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        void syncToken(session?.user.id);
      }
    );

    // Listener de changement de token (remplacement) : indépendant de la
    // session car le token est lié à l'appareil, mais on ne remplace que si
    // les notifications sont activées.
    let tokenSubscription: { remove: () => void } | null = null;
    let tokenListenerActive = true;

    async function listenTokenChanges() {
      if (!enabled) return;

      if (!tokenListenerActive) return;

      tokenSubscription = Notifications.addPushTokenListener((token) => {
        if (!token.data || !tokenListenerActive) return;

        // On ne remplace le token que si les notifications sont activées et
        // qu'un utilisateur est connecté.
        const currentUserId = userIdRef.current;
        if (!currentUserId) return;

        void replacePushToken(token.data).catch((error) => {
          console.error(
            '[Yacu Notifications] Remplacement du token échoué :',
            error
          );
        });
      });
    }

    if (enabled) {
      void listenTokenChanges();
    }

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
      tokenListenerActive = false;
      tokenSubscription?.remove();
    };
  }, [enabled]);
}
