import { useEffect } from 'react';
import { AppState } from 'react-native';
import { getActiveConversationId } from '@/lib/active-conversation';
import { touchPresence } from '@/services/presence.service';
import { markAllDelivered } from '@/services/receipt.service';
import { subscribeToMyMessages } from '@/services/message.service';
import type { LiveChannel, PresencePayload } from '@/services/live.service';
import { openConversationChannel } from '@/services/live.service';
import { supabase } from '@/lib/supabase';

const HEARTBEAT_MS = 25000;
const DELIVERY_DEBOUNCE_MS = 500;
const ACTIVE_CONVERSATION_POLL_MS = 1000;

/**
 * À monter une seule fois dans la zone connectée.
 * - Au premier plan : « je suis actif » toutes les 25 s ; une dernière fois en quittant.
 * - Au lancement, au retour au premier plan et à chaque message reçu : « reçu ».
 * - Si une conversation est ouverte à l'écran, envoie aussi un heartbeat Realtime
 *   sur le canal privé de cette conversation pour que l'interlocuteur voie la présence
 *   en temps réel.
 */
export function useAppPresence(): void {
  useEffect(() => {
    let heartbeat: ReturnType<typeof setInterval> | null = null;
    let deliveryTimer: ReturnType<typeof setTimeout> | null = null;
    let presenceChannel: LiveChannel | null = null;
    let presenceHeartbeat: ReturnType<typeof setInterval> | null = null;
    let activeConversationPoller: ReturnType<typeof setInterval> | null = null;
    let lastConversationId: string | null = null;
    let currentUserId: string | null = null;

    const beat = () => {
      touchPresence().catch(() => undefined);
    };

    const markDelivered = () => {
      markAllDelivered().catch(() => undefined);
    };

    const start = () => {
      if (heartbeat) return;

      beat();
      markDelivered();
      heartbeat = setInterval(beat, HEARTBEAT_MS);
    };

    const stop = () => {
      if (heartbeat) {
        clearInterval(heartbeat);
        heartbeat = null;
      }
    };

    const loadUserId = async () => {
      const { data } = await supabase.auth.getSession();
      currentUserId = data.session?.user.id ?? null;
    };

    const sendRealtimePresence = (conversationId: string) => {
      if (!currentUserId || !presenceChannel) return;

      const payload: PresencePayload = {
        userId: currentUserId,
        activeAt: new Date().toISOString(),
      };

      presenceChannel.sendPresence(payload);
    };

    const updatePresenceChannel = () => {
      const conversationId = getActiveConversationId();

      if (conversationId === lastConversationId) {
        // Même conversation, on envoie juste un battement si le canal est ouvert.
        if (presenceChannel && conversationId) {
          sendRealtimePresence(conversationId);
        }
        return;
      }

      // Conversation fermée ou changée : nettoyer l'ancien canal.
      if (presenceChannel) {
        presenceChannel.close();
        presenceChannel = null;
      }

      if (presenceHeartbeat) {
        clearInterval(presenceHeartbeat);
        presenceHeartbeat = null;
      }

      lastConversationId = conversationId;

      if (!conversationId) return;

      // Ouvrir un canal privé sur la conversation active et envoyer la présence.
      const channel = openConversationChannel(conversationId, {
        onTyping: () => undefined,
        onRecording: () => undefined,
        onReceipt: () => undefined,
        onPresence: () => undefined,
        onStatus: (status) => {
          if (status === 'SUBSCRIBED') {
            sendRealtimePresence(conversationId);
          }
        },
      });

      presenceChannel = channel;
      presenceHeartbeat = setInterval(() => {
        sendRealtimePresence(conversationId);
      }, HEARTBEAT_MS);
    };

    void loadUserId();

    if (AppState.currentState === 'active') {
      start();
      updatePresenceChannel();
      activeConversationPoller = setInterval(
        updatePresenceChannel,
        ACTIVE_CONVERSATION_POLL_MS
      );
    }

    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        start();
        updatePresenceChannel();
        if (!activeConversationPoller) {
          activeConversationPoller = setInterval(
            updatePresenceChannel,
            ACTIVE_CONVERSATION_POLL_MS
          );
        }
      } else {
        beat();
        stop();

        if (presenceChannel && lastConversationId) {
          sendRealtimePresence(lastConversationId);
          presenceChannel.close();
          presenceChannel = null;
        }

        if (presenceHeartbeat) {
          clearInterval(presenceHeartbeat);
          presenceHeartbeat = null;
        }

        if (activeConversationPoller) {
          clearInterval(activeConversationPoller);
          activeConversationPoller = null;
        }

        lastConversationId = null;
      }
    });

    const unsubscribeMessages = subscribeToMyMessages(() => {
      if (deliveryTimer) clearTimeout(deliveryTimer);
      deliveryTimer = setTimeout(markDelivered, DELIVERY_DEBOUNCE_MS);
    });

    return () => {
      stop();

      if (presenceChannel) {
        presenceChannel.close();
        presenceChannel = null;
      }

      if (presenceHeartbeat) {
        clearInterval(presenceHeartbeat);
        presenceHeartbeat = null;
      }

      if (activeConversationPoller) {
        clearInterval(activeConversationPoller);
        activeConversationPoller = null;
      }

      if (deliveryTimer) clearTimeout(deliveryTimer);
      appState.remove();
      unsubscribeMessages();
    };
  }, []);
}
