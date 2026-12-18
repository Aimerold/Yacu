import { supabase } from '@/lib/supabase';

export type TypingPayload = {
  /** Identifiant de l'utilisateur qui envoie l'indicateur. */
  senderId: string;
  /** État de l'indicateur de saisie. */
  typing: boolean;
  /** Nom affichable de l'utilisateur (utile pour les groupes). */
  name?: string;
};

export type RecordingPayload = {
  /** Identifiant de l'utilisateur qui envoie l'indicateur. */
  senderId: string;
  /** État de l'indicateur d'enregistrement vocal. */
  recording: boolean;
  /** Nom affichable de l'utilisateur (utile pour les groupes). */
  name?: string;
};

export type PresencePayload = {
  /** Identifiant de l'utilisateur qui envoie le battement. */
  userId: string;
  /** ISO 8601 du battement. */
  activeAt: string;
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
  sendTyping: (payload: TypingPayload) => void;
  sendRecording: (payload: RecordingPayload) => void;
  sendReceipt: () => void;
  sendPresence: (payload: PresencePayload) => void;
  sendHeartbeat: (payload: HeartbeatPayload) => void;
  close: () => void;
};

type SubscriberHandlers = {
  onTyping?: (payload: TypingPayload) => void;
  onRecording?: (payload: RecordingPayload) => void;
  onReceipt?: () => void;
  onPresence?: (payload: PresencePayload) => void;
  onHeartbeat?: (payload: HeartbeatPayload) => void;
  onStatus?: (status: string) => void;
};

const MAX_QUEUE_SIZE = 20;
const RECONNECT_DELAY_MS = 2000;
const MAX_RECONNECT_ATTEMPTS = 3;

const channels = new Map<string, ManagedChannel>();
let subscriberSequence = 0;

type ManagedChannel = {
  channel: ReturnType<typeof supabase.channel>;
  subscribers: Map<string, SubscriberHandlers>;
  subscribed: boolean;
  closed: boolean;
  reconnectAttempts: number;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  sendQueue: { event: string; payload: Record<string, unknown> }[];
};

function generateSubscriberId(): string {
  return `sub-${++subscriberSequence}`;
}

function removeManagedChannel(
  conversationId: string,
  managed: ManagedChannel
): void {
  if (!channels.has(conversationId)) return;

  managed.closed = true;
  managed.subscribers.clear();

  if (managed.reconnectTimer) {
    clearTimeout(managed.reconnectTimer);
    managed.reconnectTimer = null;
  }

  void supabase.removeChannel(managed.channel).catch((error: unknown) => {
    console.error(
      `Impossible de fermer le canal conversation:${conversationId} :`,
      error
    );
  });

  channels.delete(conversationId);
}

function dispatchTyping(managed: ManagedChannel, payload: TypingPayload): void {
  managed.subscribers.forEach((handlers) => handlers.onTyping?.(payload));
}

function dispatchRecording(
  managed: ManagedChannel,
  payload: RecordingPayload
): void {
  managed.subscribers.forEach((handlers) => handlers.onRecording?.(payload));
}

function dispatchReceipt(managed: ManagedChannel): void {
  managed.subscribers.forEach((handlers) => handlers.onReceipt?.());
}

function dispatchHeartbeat(
  managed: ManagedChannel,
  payload: HeartbeatPayload
): void {
  managed.subscribers.forEach((handlers) => handlers.onHeartbeat?.(payload));
}

function dispatchPresence(
  managed: ManagedChannel,
  payload: PresencePayload
): void {
  managed.subscribers.forEach((handlers) => handlers.onPresence?.(payload));
}

function dispatchStatus(managed: ManagedChannel, status: string): void {
  managed.subscribers.forEach((handlers) => handlers.onStatus?.(status));
}

function buildChannel(
  conversationId: string,
  managed: ManagedChannel
): ReturnType<typeof supabase.channel> {
  return supabase
    .channel(`conversation:${conversationId}`, {
      config: { private: true },
    })
    .on('broadcast', { event: 'typing' }, (message) => {
      const payload = message.payload as TypingPayload | undefined;
      if (!payload?.senderId) return;
      dispatchTyping(managed, payload);
    })
    .on('broadcast', { event: 'recording' }, (message) => {
      const payload = message.payload as RecordingPayload | undefined;
      if (!payload?.senderId) return;
      dispatchRecording(managed, payload);
    })
    .on('broadcast', { event: 'receipt' }, () => {
      dispatchReceipt(managed);
    })
    .on('broadcast', { event: 'heartbeat' }, (message) => {
      const payload = message.payload as HeartbeatPayload | undefined;
      if (!payload?.senderId) return;
      dispatchHeartbeat(managed, payload);
    })
    .on('broadcast', { event: 'presence' }, (message) => {
      const payload = message.payload as PresencePayload | undefined;
      if (!payload?.userId) return;
      dispatchPresence(managed, payload);
    })
    .subscribe((status) => {
      dispatchStatus(managed, status);

      if (status === 'SUBSCRIBED') {
        managed.subscribed = true;
        managed.reconnectAttempts = 0;
        drainQueue(managed);
        return;
      }

      managed.subscribed = false;

      if (
        status === 'CHANNEL_ERROR' ||
        status === 'TIMED_OUT' ||
        status === 'CLOSED'
      ) {
        scheduleReconnect(conversationId, managed);
      }
    });
}

function scheduleReconnect(
  conversationId: string,
  managed: ManagedChannel
): void {
  if (
    managed.closed ||
    managed.reconnectAttempts >= MAX_RECONNECT_ATTEMPTS ||
    managed.reconnectTimer
  ) {
    return;
  }

  managed.reconnectAttempts += 1;
  managed.reconnectTimer = setTimeout(() => {
    managed.reconnectTimer = null;
    if (managed.closed) return;

    const previousChannel = managed.channel;
    managed.channel = buildChannel(conversationId, managed);

    void supabase.removeChannel(previousChannel).catch((error: unknown) => {
      console.error(
        `Erreur lors du remplacement du canal conversation:${conversationId} :`,
        error
      );
    });
  }, RECONNECT_DELAY_MS);
}

function drainQueue(managed: ManagedChannel): void {
  while (managed.sendQueue.length > 0) {
    const item = managed.sendQueue.shift();
    if (item) {
      void managed.channel.send({
        type: 'broadcast',
        event: item.event,
        payload: item.payload,
      });
    }
  }
}

function send(
  managed: ManagedChannel,
  event: string,
  payload: Record<string, unknown>
): void {
  if (managed.closed) return;

  if (!managed.subscribed) {
    if (managed.sendQueue.length < MAX_QUEUE_SIZE) {
      managed.sendQueue.push({ event, payload });
    }
    return;
  }

  void managed.channel.send({
    type: 'broadcast',
    event,
    payload,
  });
}

function getOrCreateManagedChannel(
  conversationId: string
): ManagedChannel {
  const existing = channels.get(conversationId);
  if (existing) return existing;

  const managed: ManagedChannel = {
    channel: null as unknown as ReturnType<typeof supabase.channel>,
    subscribers: new Map(),
    subscribed: false,
    closed: false,
    reconnectAttempts: 0,
    reconnectTimer: null,
    sendQueue: [],
  };

  managed.channel = buildChannel(conversationId, managed);
  channels.set(conversationId, managed);
  return managed;
}

/**
 * Ouvre ou réutilise le canal privé « conversation:<id> » (autorisé par RLS : membres uniquement).
 *
 * Ce gestionnaire garantit qu'une seule souscription Supabase effective existe par
 * conversation. Plusieurs abonnés (conversation active, liste, présence) partagent le
 * même canal sous-jacent et reçoivent chacun les événements qui les concernent.
 *
 * Les événements sont éphémères et ne sont jamais stockés ; ce sont des indices
 * d'affichage, la vérité sur les reçus reste la fonction serveur.
 *
 * Améliorations de fiabilité :
 * - Les événements envoyés avant l'état SUBSCRIBED sont mis en file d'attente
 *   et expédiés dès que le canal est prêt.
 * - En cas d'erreur, de timeout ou de fermeture, le canal tente de se reconnecter jusqu'à
 *   MAX_RECONNECT_ATTEMPTS fois.
 */
export function openConversationChannel(
  conversationId: string,
  handlers: SubscriberHandlers
): LiveChannel {
  const managed = getOrCreateManagedChannel(conversationId);
  const subscriberId = generateSubscriberId();
  managed.subscribers.set(subscriberId, handlers);

  if (managed.subscribed) {
    handlers.onStatus?.('SUBSCRIBED');
  }

  return {
    sendTyping: (payload) =>
      send(managed, 'typing', payload as Record<string, unknown>),
    sendRecording: (payload) =>
      send(managed, 'recording', payload as Record<string, unknown>),
    sendReceipt: () => send(managed, 'receipt', {}),
    sendPresence: (payload) =>
      send(managed, 'presence', payload as Record<string, unknown>),
    sendHeartbeat: (payload) =>
      send(managed, 'heartbeat', payload as Record<string, unknown>),
    close: () => {
      managed.subscribers.delete(subscriberId);
      if (managed.subscribers.size === 0) {
        removeManagedChannel(conversationId, managed);
      }
    },
  };
}

/** Réinitialise l'état interne du gestionnaire. Réservé aux tests. */
export function __resetLiveChannelsForTests(): void {
  channels.forEach((managed) => {
    managed.closed = true;
    managed.subscribers.clear();
    if (managed.reconnectTimer) {
      clearTimeout(managed.reconnectTimer);
      managed.reconnectTimer = null;
    }
    void supabase.removeChannel(managed.channel).catch(() => undefined);
  });
  channels.clear();
}
