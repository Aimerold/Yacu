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

export type LiveChannel = {
  sendTyping: (typing: boolean) => void;
  sendRecording: (recording: boolean) => void;
  sendReceipt: () => void;
  sendPresence: (payload: PresencePayload) => void;
  close: () => void;
};

/**
 * Ouvre le canal privé « conversation:<id> » (autorisé par RLS : membres uniquement).
 * Les événements sont éphémères et ne sont jamais stockés ; ce sont des indices
 * d'affichage, la vérité sur les reçus reste la fonction serveur.
 */
export function openConversationChannel(
  conversationId: string,
  handlers: {
    onTyping: (typing: boolean) => void;
    onRecording: (recording: boolean) => void;
    onReceipt: () => void;
    onPresence: (payload: PresencePayload) => void;
    onStatus: (status: string) => void;
  }
): LiveChannel {
  let subscribed = false;

  const channel = supabase
    .channel(`conversation:${conversationId}`, { config: { private: true } })
    .on('broadcast', { event: 'typing' }, (message) => {
      const payload = message.payload as { typing?: boolean } | undefined;
      handlers.onTyping(!!payload?.typing);
    })
    .on('broadcast', { event: 'recording' }, (message) => {
      const payload = message.payload as RecordingPayload | undefined;
      handlers.onRecording(!!payload?.recording);
    })
    .on('broadcast', { event: 'receipt' }, () => handlers.onReceipt())
    .on('broadcast', { event: 'presence' }, (message) => {
      const payload = message.payload as PresencePayload | undefined;
      if (payload?.userId) handlers.onPresence(payload);
    })
    .subscribe((status) => {
      subscribed = status === 'SUBSCRIBED';
      handlers.onStatus(status);
    });

  function send(event: string, payload: Record<string, unknown>) {
    if (!subscribed) return;

    void channel.send({ type: 'broadcast', event, payload });
  }

  return {
    sendTyping: (typing) => send('typing', { typing }),
    sendRecording: (recording) => send('recording', { recording }),
    sendReceipt: () => send('receipt', {}),
    sendPresence: (payload) => send('presence', payload as unknown as Record<string, unknown>),
    close: () => {
      subscribed = false;
      void supabase.removeChannel(channel);
    },
  };
}
