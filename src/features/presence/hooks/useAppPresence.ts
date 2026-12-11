import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import {
  addActiveConversationListener,
  getActiveConversationId,
} from '@/lib/active-conversation';
import { supabase } from '@/lib/supabase';
import { subscribeToMyMessages } from '@/services/message.service';
import type { LiveChannel, PresencePayload } from '@/services/live.service';
import { openConversationChannel } from '@/services/live.service';
import { touchPresence } from '@/services/presence.service';
import { markAllDelivered } from '@/services/receipt.service';

const HEARTBEAT_MS = 25000;
const DELIVERY_DEBOUNCE_MS = 500;

/**
 * À monter une seule fois dans la zone connectée.
 * - Au premier plan : « je suis actif » toutes les 25 s.
 * - À chaque message reçu : « reçu ».
 * - Si une conversation est ouverte à l'écran, envoie aussi un heartbeat Realtime
 *   sur le canal privé de cette conversation pour que l'interlocuteur voie la présence
 *   en temps réel.
 *
 * Améliorations par rapport à l'implémentation précédente :
 * - Plus de polling toutes les secondes : on écoute les changements de conversation active.
 * - Le canal Realtime est reconnecté automatiquement en cas d'erreur.
 * - Les événements Realtime sont mis en file d'attente tant que le canal n'est pas SUBSCRIBED.
 * - markAllDelivered au démarrage est retiré : il est déjà déclenché par AppLayout.
 */
export function useAppPresence(): void {
  const heartbeatRef = useRef<ReturnType<typeof setInterval> | null>(
    null
  );
  const presenceChannelRef = useRef<LiveChannel | null>(null);
  const presenceHeartbeatRef = useRef<ReturnType<typeof setInterval> | null>(
    null
  );
  const currentUserIdRef = useRef<string | null>(null);
  const lastConversationIdRef = useRef<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let cleanupActiveConversation: (() => void) | null = null;

    const loadUserId = async () => {
      const { data } = await supabase.auth.getSession();
      currentUserIdRef.current = data.session?.user.id ?? null;
    };

    void loadUserId();

    const beat = () => {
      touchPresence().catch(() => undefined);
    };

    const stopHeartbeat = () => {
      if (heartbeatRef.current) {
        clearInterval(heartbeatRef.current);
        heartbeatRef.current = null;
      }
    };

    const stopPresenceHeartbeat = () => {
      if (presenceHeartbeatRef.current) {
        clearInterval(presenceHeartbeatRef.current);
        presenceHeartbeatRef.current = null;
      }
    };

    const closePresenceChannel = () => {
      if (presenceChannelRef.current) {
        presenceChannelRef.current.close();
        presenceChannelRef.current = null;
      }
    };

    const sendRealtimePresence = (conversationId: string) => {
      const userId = currentUserIdRef.current;
      if (!userId) return;

      const payload: PresencePayload = {
        userId,
        activeAt: new Date().toISOString(),
      };

      presenceChannelRef.current?.sendPresence(payload);
    };

    const updatePresenceChannel = (conversationId: string | null) => {
      if (conversationId === lastConversationIdRef.current) {
        if (conversationId) {
          sendRealtimePresence(conversationId);
        }
        return;
      }

      closePresenceChannel();
      stopPresenceHeartbeat();
      lastConversationIdRef.current = conversationId;

      if (!conversationId) return;

      const channel = openConversationChannel(conversationId, {
        onTyping: () => undefined,
        onRecording: () => undefined,
        onReceipt: () => undefined,
        onPresence: () => undefined,
        onStatus: (status) => {
          if (!mountedRef.current) return;

          if (status === 'SUBSCRIBED') {
            sendRealtimePresence(conversationId);
          }
        },
      });

      presenceChannelRef.current = channel;
      presenceHeartbeatRef.current = setInterval(() => {
        if (AppState.currentState === 'active') {
          sendRealtimePresence(conversationId);
        }
      }, HEARTBEAT_MS);
    };

    const start = () => {
      if (heartbeatRef.current) return;

      beat();
      heartbeatRef.current = setInterval(beat, HEARTBEAT_MS);
    };

    const stop = () => {
      stopHeartbeat();
      beat();
    };

    const handleAppStateChange = (state: string) => {
      if (state === 'active') {
        start();
        updatePresenceChannel(getActiveConversationId());
      } else {
        const lastId = lastConversationIdRef.current;
        stop();

        if (lastId) {
          sendRealtimePresence(lastId);
        }

        closePresenceChannel();
        stopPresenceHeartbeat();
        lastConversationIdRef.current = null;
      }
    };

    if (AppState.currentState === 'active') {
      start();
      updatePresenceChannel(getActiveConversationId());
    }

    cleanupActiveConversation = addActiveConversationListener(
      (conversationId) => {
        if (AppState.currentState !== 'active') return;
        updatePresenceChannel(conversationId);
      }
    );

    const appState = AppState.addEventListener('change', handleAppStateChange);

    return () => {
      cleanupActiveConversation?.();
      appState.remove();
      stopHeartbeat();
      closePresenceChannel();
      stopPresenceHeartbeat();
    };
  }, []);

  useEffect(() => {
    let deliveryTimer: ReturnType<typeof setTimeout> | null = null;

    const unsubscribeMessages = subscribeToMyMessages(() => {
      if (deliveryTimer) clearTimeout(deliveryTimer);
      deliveryTimer = setTimeout(() => {
        markAllDelivered().catch(() => undefined);
      }, DELIVERY_DEBOUNCE_MS);
    });

    return () => {
      if (deliveryTimer) clearTimeout(deliveryTimer);
      unsubscribeMessages();
    };
  }, []);
}
