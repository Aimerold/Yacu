import { useCallback, useEffect, useRef, useState } from 'react';
import {
  openConversationChannel,
  type HeartbeatPayload,
  type LiveChannel,
} from '@/services/live.service';

const PEER_TYPING_TTL_MS = 5000;
const MAX_CHANNELS = 20;

export type ConversationLiveState = {
  typing: boolean;
  recording: boolean;
  senderId: string | null;
  name: string | null;
};

/**
 * Abonnement temps réel léger pour la liste des conversations.
 *
 * Pour chaque conversation affichée, on ouvre un canal privé
 * `conversation:<id>` et on écoute les événements `heartbeat`.
 * L'état (typing/recording) est maintenu avec un TTL : si le battement
 * cesse, l'indicateur s'efface de lui-même.
 *
 * Limites :
 * - Au maximum MAX_CHANNELS (20) canaux ouverts simultanément.
 * - On ignore les battements émis par l'utilisateur courant.
 */
export function useConversationListLive(
  conversationIds: string[],
  myId: string | null | undefined
): Map<string, ConversationLiveState> {
  const [states, setStates] = useState<Map<string, ConversationLiveState>>(
    new Map()
  );
  const channelsRef = useRef<Map<string, LiveChannel>>(new Map());
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map()
  );
  const myIdRef = useRef(myId);

  useEffect(() => {
    myIdRef.current = myId;
  }, [myId]);

  const clearState = useCallback((conversationId: string) => {
    setStates((previous) => {
      if (!previous.has(conversationId)) return previous;

      const next = new Map(previous);
      next.delete(conversationId);
      return next;
    });
  }, []);

  const setLiveState = useCallback(
    (conversationId: string, state: ConversationLiveState) => {
      setStates((previous) => {
        const current = previous.get(conversationId);
        if (
          current &&
          current.typing === state.typing &&
          current.recording === state.recording &&
          current.senderId === state.senderId &&
          current.name === state.name
        ) {
          return previous;
        }

        const next = new Map(previous);
        next.set(conversationId, state);
        return next;
      });
    },
    []
  );

  const handleHeartbeat = useCallback(
    (conversationId: string, payload: HeartbeatPayload) => {
      if (payload.senderId === myIdRef.current) return;

      setLiveState(conversationId, {
        typing: payload.typing,
        recording: payload.recording,
        senderId: payload.senderId,
        name: payload.name,
      });

      const existing = timersRef.current.get(conversationId);
      if (existing) clearTimeout(existing);

      timersRef.current.set(
        conversationId,
        setTimeout(() => {
          clearState(conversationId);
        }, PEER_TYPING_TTL_MS)
      );
    },
    [clearState, setLiveState]
  );

  useEffect(() => {
    const visibleIds = conversationIds.slice(0, MAX_CHANNELS);
    const currentChannels = channelsRef.current;
    const currentTimers = timersRef.current;

    // Ouvrir les canaux des conversations qui entrent dans le slice visible.
    visibleIds.forEach((id) => {
      if (currentChannels.has(id)) return;

      const channel = openConversationChannel(id, {
        onTyping: () => {},
        onRecording: () => {},
        onReceipt: () => {},
        onPresence: () => {},
        onHeartbeat: (payload) => handleHeartbeat(id, payload),
        onStatus: () => {},
      });

      currentChannels.set(id, channel);
    });

    // Fermer les canaux des conversations qui sortent du slice visible.
    currentChannels.forEach((channel, id) => {
      if (!visibleIds.includes(id)) {
        channel.close();
        currentChannels.delete(id);

        const timer = currentTimers.get(id);
        if (timer) clearTimeout(timer);
        currentTimers.delete(id);
        clearState(id);
      }
    });

    return () => {
      currentChannels.forEach((channel) => channel.close());
      currentChannels.clear();
      currentTimers.forEach((timer) => clearTimeout(timer));
      currentTimers.clear();
      setStates(new Map());
    };
  }, [conversationIds, handleHeartbeat, clearState]);

  return states;
}
