import { supabase } from '@/lib/supabase';

export type PresencePayload = {
  /** Identifiant de l'utilisateur qui envoie le battement. */
  userId: string;
  /** ISO 8601 du battement. */
  activeAt: string;
};

export type RecordingPayload = {
  recording: boolean;
};

export type HeartbeatPayload = {
  /** Identifiant de l'utilisateur qui émet le battement. */
  senderId: string;
  /** Indique si l'utilisateur est en train d'écrire. */
  typing: boolean;
  /** Indique si l'utilisateur est en train d'enregistrer un vocal. */
  recording: boolean;
  /** Nom affichable de l'utilisateur (utile pour les groupes). */
  name: string;
};

export type LiveChannel = {
  sendTyping: (typing: boolean) => void;
  sendRecording: (recording: boolean) => void;
  sendReceipt: () => void;
  sendPresence: (payload: PresencePayload) => void;
  sendHeartbeat: (payload: HeartbeatPayload) => void;
  close: () => void;
};

const MAX_QUEUE_SIZE = 20;
const RECONNECT_DELAY_MS = 2000;
const MAX_RECONNECT_ATTEMPTS = 3;

/**
 * Ouvre le canal privé « conversation:<id> » (autorisé par RLS : membres uniquement).
 * Les événements sont éphémères et ne sont jamais stockés ; ce sont des indices
 * d'affichage, la vérité sur les reçus reste la fonction serveur.
 *
 * Améliorations de fiabilité :
 * - Les événements envoyés avant l'état SUBSCRIBED sont mis en file d'attente
 *   et expédiés dès que le canal est prêt.
 * - En cas d'erreur ou de déconnexion, le canal tente de se reconnecter jusqu'à
 *   MAX_RECONNECT_ATTEMPTS fois.
 */
export function openConversationChannel(
  conversationId: string,
  handlers: {
    onTyping: (typing: boolean) => void;
    onRecording: (recording: boolean) => void;
    onReceipt: () => void;
    onPresence: (payload: PresencePayload) => void;
    onHeartbeat?: (payload: HeartbeatPayload) => void;
    onStatus: (status: string) => void;
  }
): LiveChannel {
  let subscribed = false;
  let closed = false;
  let reconnectAttempts = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let currentChannel: ReturnType<typeof supabase.channel> | null = null;
  const sendQueue: { event: string; payload: Record<string, unknown> }[] =
    [];

  const buildChannel = () => {
    const channel = supabase
      .channel(`conversation:${conversationId}`, {
        config: { private: true },
      })
      .on('broadcast', { event: 'typing' }, (message) => {
        const payload = message.payload as { typing?: boolean } | undefined;
        handlers.onTyping(!!payload?.typing);
      })
      .on('broadcast', { event: 'recording' }, (message) => {
        const payload = message.payload as RecordingPayload | undefined;
        handlers.onRecording(!!payload?.recording);
      })
      .on('broadcast', { event: 'receipt' }, () => handlers.onReceipt())
      .on('broadcast', { event: 'heartbeat' }, (message) => {
        const payload = message.payload as HeartbeatPayload | undefined;
        if (payload?.senderId) handlers.onHeartbeat?.(payload);
      })
      .on('broadcast', { event: 'presence' }, (message) => {
        const payload = message.payload as PresencePayload | undefined;
        if (payload?.userId) handlers.onPresence(payload);
      })
      .subscribe((status) => {
        handlers.onStatus(status);

        if (status === 'SUBSCRIBED') {
          subscribed = true;
          reconnectAttempts = 0;
          drainQueue();
          return;
        }

        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          subscribed = false;
          scheduleReconnect();
        }
      });

    currentChannel = channel;
    return channel;
  };

  const scheduleReconnect = () => {
    if (
      closed ||
      reconnectAttempts >= MAX_RECONNECT_ATTEMPTS ||
      reconnectTimer
    ) {
      return;
    }

    reconnectAttempts += 1;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (!closed) {
        void supabase.removeChannel(currentChannel!).then(() => {
          if (!closed) {
            buildChannel();
          }
        });
      }
    }, RECONNECT_DELAY_MS);
  };

  const send = (event: string, payload: Record<string, unknown>) => {
    if (closed) return;

    if (!subscribed) {
      if (sendQueue.length < MAX_QUEUE_SIZE) {
        sendQueue.push({ event, payload });
      }
      return;
    }

    void currentChannel?.send({
      type: 'broadcast',
      event,
      payload,
    });
  };

  const drainQueue = () => {
    while (sendQueue.length > 0) {
      const item = sendQueue.shift();
      if (item) {
        void currentChannel?.send({
          type: 'broadcast',
          event: item.event,
          payload: item.payload,
        });
      }
    }
  };

  buildChannel();

  return {
    sendTyping: (typing) => send('typing', { typing }),
    sendRecording: (recording) => send('recording', { recording }),
    sendReceipt: () => send('receipt', {}),
    sendPresence: (payload) =>
      send('presence', payload as unknown as Record<string, unknown>),
    sendHeartbeat: (payload) =>
      send('heartbeat', payload as unknown as Record<string, unknown>),
    close: () => {
      closed = true;
      subscribed = false;
      sendQueue.length = 0;

      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }

      if (currentChannel) {
        void supabase.removeChannel(currentChannel);
      }
    },
  };
}
