import { dismissFullScreenIncomingCall, presentFullScreenIncomingCall } from '@/lib/full-screen-call';
import type { IncomingCallNotificationData } from '@modules/full-screen-call';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { AppState, Platform } from 'react-native';

export const BACKGROUND_INCOMING_CALL_TASK = 'background-incoming-call-task';

/**
 * Payload attendu dans une background notification d'appel entrant.
 *
 * Deux modes sont supportés :
 * - `presentationStyle: 'full_screen_intent'` : push data-only (pas de
 *   title/body). Le task JS affiche la notification full-screen intent via
 *   le module natif `FullScreenCall`.
 * - `presentationStyle: 'standard'` : notification classique (title/body/
 *   channelId/sound) déjà présentée par le système Android. Le task ne doit
 *   rien afficher pour éviter une double sonnerie/interface.
 *
 * Le mode 'standard' est le fallback actif par défaut côté serveur ; le mode
 * data-only ne sera activé qu'après validation physique sur Android.
 */
type BackgroundIncomingCallPayload = {
  type: 'incoming_call';
  callId: string;
  conversationId: string;
  callerName: string;
  callMode: 'audio' | 'video';
  /** Mode d'affichage : 'standard' = notification classique déjà gérée par le
   *  système ; 'full_screen_intent' = le task doit afficher le plein écran. */
  presentationStyle: 'standard' | 'full_screen_intent';
};

function parseIncomingCallPayload(
  data: unknown
): BackgroundIncomingCallPayload | null {
  if (typeof data !== 'object' || data === null) {
    return null;
  }

  const typed = data as Record<string, unknown>;

  if (typed.type !== 'incoming_call') {
    return null;
  }

  if (
    typeof typed.callId !== 'string' ||
    typeof typed.conversationId !== 'string'
  ) {
    return null;
  }

  const presentationStyle =
    typed.presentationStyle === 'standard' ? 'standard' : 'full_screen_intent';
  const callMode = typed.callMode === 'video' ? 'video' : 'audio';

  return {
    type: 'incoming_call',
    callId: typed.callId,
    conversationId: typed.conversationId,
    callerName: typeof typed.callerName === 'string' ? typed.callerName : 'Incoming call',
    callMode,
    presentationStyle,
  };
}

if (Platform.OS !== 'web') {
  TaskManager.defineTask<Notifications.NotificationTaskPayload>(
    BACKGROUND_INCOMING_CALL_TASK,
    async ({ data, error }) => {
      if (error) {
        console.warn(
          '[Yacu BackgroundCall] Erreur dans le background task :',
          error
        );
        return;
      }

      const payload = parseIncomingCallPayload(data);
      if (!payload) {
        return;
      }

      // Au premier plan, l'interface est déjà gérée par IncomingCallModal via
      // Supabase Realtime. Déclencher le full-screen intent créerait un doublon
      // d'interface et potentiellement une double sonnerie (Mission 6).
      if (AppState.currentState === 'active') {
        return;
      }

      // En mode fallback, la notification classique (title/body/channelId/sound)
      // est déjà affichée par le système Android. Le task ne doit pas ajouter
      // un second affichage/sonnerie.
      if (payload.presentationStyle === 'standard') {
        return;
      }

      const notificationData: IncomingCallNotificationData = {
        title: payload.callerName,
        body: payload.callMode === 'video' ? 'Incoming video call…' : 'Incoming audio call…',
        callId: payload.callId,
        conversationId: payload.conversationId,
      };

      try {
        presentFullScreenIncomingCall(notificationData);
      } catch (e) {
        console.warn(
          '[Yacu BackgroundCall] Impossible d\'afficher le full-screen intent :',
          e
        );
      }
    }
  );
}

/**
 * Enregistre le background task auprès d'`expo-notifications`.
 * Doit être appelée une seule fois au démarrage de l'application.
 *
 * Sur Android, ce task est exécuté même quand l'application est en
 * arrière-plan ou terminée, à condition que le push soit un headless
 * background notification (data-only + contentAvailable: true).
 */
export async function registerBackgroundIncomingCallTask(): Promise<void> {
  if (Platform.OS === 'web') return;

  try {
    await Notifications.registerTaskAsync(BACKGROUND_INCOMING_CALL_TASK);
  } catch (error) {
    console.warn(
      '[Yacu BackgroundCall] Impossible d\'enregistrer le background task :',
      error
    );
  }
}

/**
 * Désenregistre le background task. Utilisé lors de la déconnexion ou pour
 * éviter de traiter des notifications quand les push sont désactivés.
 */
export async function unregisterBackgroundIncomingCallTask(): Promise<void> {
  if (Platform.OS === 'web') return;

  try {
    await Notifications.unregisterTaskAsync(BACKGROUND_INCOMING_CALL_TASK);
  } catch (error) {
    console.warn(
      '[Yacu BackgroundCall] Impossible de désenregistrer le background task :',
      error
    );
  }
}

export { dismissFullScreenIncomingCall };
