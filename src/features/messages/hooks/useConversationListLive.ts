import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  openConversationChannel,
  type HeartbeatPayload,
  type LiveChannel,
  type RecordingPayload,
  type TypingPayload,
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
 * `conversation:<id>` et on écoute les événements `heartbeat`, `typing` et
 * `recording`. L'état (typing/recording) est maintenu avec un TTL : si le
 * battement cesse, l'indicateur s'efface de lui-même.
 *
 * Limites :
 * - Au maximum MAX_CHANNELS (20) canaux ouverts simultanément.
 * - On ignore les événements émis par l'utilisateur courant.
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

  // Stabilise le tableau reçu : évite de ré-ouvrir tous les canaux quand le
  // parent recrée le tableau à chaque render avec les mêmes ids.
  const conversationIdsKey = conversationIds.join(',');
  const stableConversationIds = useMemo(
    () => conversationIds,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [conversationIdsKey]
  );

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

        // Si aucun indicateur n'est actif, on efface l'état au lieu de le garder vide.
        if (!state.typing && !state.recording) {
          if (!previous.has(conversationId)) return previous;
          const next = new Map(previous);
          next.delete(conversationId);
          return next;
        }

        const next = new Map(previous);
        next.set(conversationId, state);
        return next;
      });
    },
    []
  );

  const resetTimer = useCallback(
    (conversationId: string) => {
      const existing = timersRef.current.get(conversationId);
      if (existing) clearTimeout(existing);

      timersRef.current.set(
        conversationId,
        setTimeout(() => {
          clearState(conversationId);
        }, PEER_TYPING_TTL_MS)
      );
    },
    [clearState]
  );

  const handleTyping = useCallback(
    (conversationId: string, payload: TypingPayload) => {
      if (payload.senderId === myIdRef.current) return;

      setStates((previous) => {
        const current = previous.get(conversationId);
        const nextState: ConversationLiveState = {
          typing: payload.typing,
          recording: current?.recording ?? false,
          senderId: payload.typing
            ? payload.senderId
            : (current?.senderId ?? null),
          name: payload.typing
            ? (payload.name ?? null)
            : (current?.name ?? null),
        };

        if (!nextState.typing && !nextState.recording) {
          if (!previous.has(conversationId)) return previous;
          const next = new Map(previous);
          next.delete(conversationId);
          return next;
        }

        if (
          current &&
          current.typing === nextState.typing &&
          current.recording === nextState.recording &&
          current.senderId === nextState.senderId &&
          current.name === nextState.name
        ) {
          return previous;
        }

        const next = new Map(previous);
        next.set(conversationId, nextState);
        return next;
      });

      resetTimer(conversationId);
    },
    [resetTimer]
  );

  const handleRecording = useCallback(
    (conversationId: string, payload: RecordingPayload) => {
      if (payload.senderId === myIdRef.current) return;

      setStates((previous) => {
        const current = previous.get(conversationId);
        const nextState: ConversationLiveState = {
          typing: current?.typing ?? false,
          recording: payload.recording,
          senderId: payload.recording
            ? payload.senderId
            : (current?.senderId ?? null),
          name: payload.recording
            ? (payload.name ?? null)
            : (current?.name ?? null),
        };

        if (!nextState.typing && !nextState.recording) {
          if (!previous.has(conversationId)) return previous;
          const next = new Map(previous);
          next.delete(conversationId);
          return next;
        }

        if (
          current &&
          current.typing === nextState.typing &&
          current.recording === nextState.recording &&
          current.senderId === nextState.senderId &&
          current.name === nextState.name
        ) {
          return previous;
        }

        const next = new Map(previous);
        next.set(conversationId, nextState);
        return next;
      });

      resetTimer(conversationId);
    },
    [resetTimer]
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

      resetTimer(conversationId);
    },
    [setLiveState, resetTimer]
  );

  useEffect(() => {
    const visibleIds = stableConversationIds.slice(0, MAX_CHANNELS);
    const currentChannels = channelsRef.current;
    const currentTimers = timersRef.current;

    // Ouvrir les canaux des conversations qui entrent dans le slice visible.
    visibleIds.forEach((id) => {
      if (currentChannels.has(id)) return;

      const channel = openConversationChannel(id, {
        onTyping: (payload) => handleTyping(id, payload),
        onRecording: (payload) => handleRecording(id, payload),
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
  }, [stableConversationIds, handleTyping, handleRecording, handleHeartbeat, clearState]);

  return states;
}
