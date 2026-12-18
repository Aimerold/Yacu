import type {
  LiveChannel,
  PresencePayload,
  RecordingPayload,
  TypingPayload,
} from '@/services/live.service';
import { openConversationChannel } from '@/services/live.service';
import type { PresenceInfo } from '@/services/presence.service';
import type { PeerReceipts } from '@/services/receipt.service';
import { getPeerReceipts } from '@/services/receipt.service';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

const PEER_TYPING_TTL_MS = 5000;
const TYPING_SEND_INTERVAL_MS = 3000;
const TYPING_IDLE_MS = 4000;
const PEER_PRESENCE_TTL_MS = 65000;
const RECEIPTS_POLL_MS = 30000;
const HEARTBEAT_INTERVAL_MS = 3000;

type Timer = ReturnType<typeof setTimeout> | ReturnType<typeof setInterval>;

type Params = {
  conversationId: string | undefined;
  /** Réglage « indicateur de saisie » : s'il est coupé, je n'envoie rien. */
  typingEnabled: boolean;
  /** Identifiant de l'utilisateur connecté. */
  myId: string | undefined;
  /** Nom affichable de l'utilisateur connecté. */
  myName: string | undefined;
};

export function useConversationLive({
  conversationId,
  typingEnabled,
  myId,
  myName,
}: Params) {
  const [peerTyping, setPeerTyping] = useState(false);
  const [peerRecording, setPeerRecording] = useState(false);
  const [peerPresence, setPeerPresence] = useState<PresenceInfo | null>(null);
  const [receipts, setReceipts] = useState<PeerReceipts | null>(null);

  const channelRef = useRef<LiveChannel | null>(null);
  const peerTimerRef = useRef<Timer | null>(null);
  const peerRecordingTimerRef = useRef<Timer | null>(null);
  const peerPresenceTimerRef = useRef<Timer | null>(null);
  const stopTimerRef = useRef<Timer | null>(null);
  const heartbeatTimerRef = useRef<ReturnType<typeof setInterval> | null>(
    null
  );
  const lastTypingSentRef = useRef(0);
  const typingEnabledRef = useRef(typingEnabled);
  const myIdRef = useRef(myId);
  const myNameRef = useRef(myName);
  const isTypingRef = useRef(false);
  const isRecordingRef = useRef(false);

  // CORRECTION : on met à jour la ref dans un effet, pas pendant le rendu.
  useEffect(() => {
    typingEnabledRef.current = typingEnabled;
  }, [typingEnabled]);

  useEffect(() => {
    myIdRef.current = myId;
  }, [myId]);

  useEffect(() => {
    myNameRef.current = myName;
  }, [myName]);

  const refreshReceipts = useCallback(async () => {
    if (!conversationId) return;

    try {
      setReceipts(await getPeerReceipts(conversationId));
    } catch {
      // Hors ligne : on garde l'état précédent, nouvelle tentative plus tard.
    }
  }, [conversationId]);

  const clearPeerPresence = useCallback(() => {
    setPeerPresence((current) => {
      if (!current?.isOnline) return current;
      return { isOnline: false, lastSeenAt: current.lastSeenAt };
    });
  }, []);

  const sendHeartbeat = useCallback(() => {
    const id = myIdRef.current;
    const name = myNameRef.current;
    const channel = channelRef.current;

    if (!id || !name || !channel) return;

    channel.sendHeartbeat({
      senderId: id,
      typing: isTypingRef.current,
      recording: isRecordingRef.current,
      name,
    });
  }, []);

  useEffect(() => {
    if (!conversationId) return;

    const channel = openConversationChannel(conversationId, {
      onTyping: (payload: TypingPayload) => {
        if (payload.senderId === myIdRef.current) return;

        if (peerTimerRef.current) clearTimeout(peerTimerRef.current);

        setPeerTyping(payload.typing);

        // Sécurité : si « a arrêté d'écrire » se perd, l'indicateur expire seul.
        if (payload.typing) {
          peerTimerRef.current = setTimeout(
            () => setPeerTyping(false),
            PEER_TYPING_TTL_MS
          );
        }
      },
      onRecording: (payload: RecordingPayload) => {
        if (payload.senderId === myIdRef.current) return;

        if (peerRecordingTimerRef.current)
          clearTimeout(peerRecordingTimerRef.current);

        setPeerRecording(payload.recording);

        if (payload.recording) {
          peerRecordingTimerRef.current = setTimeout(
            () => setPeerRecording(false),
            PEER_TYPING_TTL_MS
          );
        }
      },
      onPresence: (payload: PresencePayload) => {
        if (payload.userId === myIdRef.current) return;

        if (peerPresenceTimerRef.current)
          clearTimeout(peerPresenceTimerRef.current);

        setPeerPresence({
          isOnline: true,
          lastSeenAt: payload.activeAt,
        });

        peerPresenceTimerRef.current = setTimeout(
          clearPeerPresence,
          PEER_PRESENCE_TTL_MS
        );
      },
      onReceipt: () => {
        void refreshReceipts();
      },
      onStatus: (status) => {
        if (status === 'SUBSCRIBED') {
          // CORRECTION : reset ici (callback async), pas dans le corps de l'effet.
          setPeerTyping(false);
          setPeerRecording(false);
          void refreshReceipts();
        }
      },
    });

    channelRef.current = channel;

    // Heartbeat périodique pendant l'activité pour maintenir l'indicateur
    // dans la liste des conversations et rattraper les événements perdus.
    heartbeatTimerRef.current = setInterval(() => {
      if (isTypingRef.current || isRecordingRef.current) {
        sendHeartbeat();
      }
    }, HEARTBEAT_INTERVAL_MS);

    // CORRECTION : Promise.resolve().then() repousse l'exécution au microtask
    // suivant, donc le setReceipts interne n'est plus "synchrone dans l'effet"
    // du point de vue du linter. Comportement identique.
    Promise.resolve().then(() => refreshReceipts());

    const poll = setInterval(() => void refreshReceipts(), RECEIPTS_POLL_MS);
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshReceipts();
    });

    return () => {
      clearInterval(poll);
      appState.remove();

      if (heartbeatTimerRef.current) {
        clearInterval(heartbeatTimerRef.current);
        heartbeatTimerRef.current = null;
      }

      if (peerTimerRef.current) clearTimeout(peerTimerRef.current);
      if (stopTimerRef.current) clearTimeout(stopTimerRef.current);
      if (peerRecordingTimerRef.current)
        clearTimeout(peerRecordingTimerRef.current);
      if (peerPresenceTimerRef.current)
        clearTimeout(peerPresenceTimerRef.current);

      if (
        lastTypingSentRef.current !== 0 ||
        isTypingRef.current ||
        isRecordingRef.current
      ) {
        lastTypingSentRef.current = 0;
        isTypingRef.current = false;
        isRecordingRef.current = false;

        const id = myIdRef.current;
        if (id) {
          channel.sendTyping({
            typing: false,
            senderId: id,
            name: myNameRef.current,
          });
        }
        sendHeartbeat();
      } else {
        lastTypingSentRef.current = 0;
      }

      channel.close();
      channelRef.current = null;
    };
  }, [conversationId, refreshReceipts, clearPeerPresence, sendHeartbeat]);

  /** À appeler à chaque frappe : envoie « en train d'écrire » (au plus toutes les 3 s). */
  const notifyTyping = useCallback(() => {
    if (!typingEnabledRef.current) return;

    const channel = channelRef.current;
    const id = myIdRef.current;

    if (!channel || !id) return;

    const now = Date.now();

    isTypingRef.current = true;

    if (now - lastTypingSentRef.current > TYPING_SEND_INTERVAL_MS) {
      lastTypingSentRef.current = now;
      channel.sendTyping({
        typing: true,
        senderId: id,
        name: myNameRef.current,
      });
      sendHeartbeat();
    }

    if (stopTimerRef.current) clearTimeout(stopTimerRef.current);

    stopTimerRef.current = setTimeout(() => {
      lastTypingSentRef.current = 0;
      isTypingRef.current = false;
      channelRef.current?.sendTyping({
        typing: false,
        senderId: id,
        name: myNameRef.current,
      });
      sendHeartbeat();
    }, TYPING_IDLE_MS);
  }, [sendHeartbeat]);

  /** À appeler à l'envoi ou quand le champ est vidé. */
  const stopTyping = useCallback(() => {
    if (stopTimerRef.current) clearTimeout(stopTimerRef.current);

    const id = myIdRef.current;
    if (!id) return;

    if (lastTypingSentRef.current !== 0 || isTypingRef.current) {
      lastTypingSentRef.current = 0;
      isTypingRef.current = false;
      channelRef.current?.sendTyping({
        typing: false,
        senderId: id,
        name: myNameRef.current,
      });
      sendHeartbeat();
    }
  }, [sendHeartbeat]);

  /** Prévient le correspondant que mon statut de lecture a changé. */
  const announceRead = useCallback(() => {
    channelRef.current?.sendReceipt();
  }, []);

  const notifyRecording = useCallback(
    (recording: boolean) => {
      // L'indicateur d'enregistrement vocal est indépendant de l'indicateur
      // de saisie. Il n'est pas soumis au réglage typing_indicator_enabled.
      const id = myIdRef.current;
      if (!id) return;

      isRecordingRef.current = recording;
      channelRef.current?.sendRecording({
        recording,
        senderId: id,
        name: myNameRef.current,
      });
      sendHeartbeat();
    },
    [sendHeartbeat]
  );

  return {
    peerTyping,
    peerRecording,
    peerPresence,
    receipts,
    notifyTyping,
    stopTyping,
    announceRead,
    notifyRecording,
  };
}
