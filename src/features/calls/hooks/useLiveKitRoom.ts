import { getLiveKitConnection } from '@/services/livekit.service';
import {
  getRecordingPermissionsAsync,
  requestRecordingPermissionsAsync,
} from 'expo-audio';
import { Room, RoomEvent } from 'livekit-client';
import { Platform } from 'react-native';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

export type UseLiveKitRoomOptions = {
  callId: string | undefined;
  conversationId: string | undefined;
  /** Déclenché quand la connexion doit être tentée. */
  connect: boolean;
  /** Appelé quand une déconnexion fatale est détectée (réseau, permission refusée…). */
  onFatalDisconnect: (error: string) => void;
};

type AudioSessionLike = {
  startAudioSession: () => Promise<void>;
  stopAudioSession: () => Promise<void>;
  getAudioOutputs: () => Promise<string[]>;
  selectAudioOutput: (deviceId: string) => Promise<void>;
};

export type UseLiveKitRoomResult = {
  room: Room;
  connecting: boolean;
  connected: boolean;
  reconnecting: boolean;
  muted: boolean;
  speakerOn: boolean;
  error: string;
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
  toggleMute: () => Promise<void>;
  toggleSpeaker: () => Promise<void>;
};

const RECONNECTION_TIMEOUT_MS = 25 * 1000;

/**
 * Gère le cycle de vie d'une room LiveKit : création, connexion,
 * audio session, micro, événements et nettoyage.
 *
 * L'instance de Room est reconstruite à chaque changement de `callId` et les
 * états internes sont réinitialisés, afin qu'un nouvel appel ne puisse jamais
 * réutiliser la connexion ou les flags de l'appel précédent.
 */
export function useLiveKitRoom({
  callId,
  conversationId,
  connect: shouldConnect,
  onFatalDisconnect,
}: UseLiveKitRoomOptions): UseLiveKitRoomResult {
  const [room] = useState(() => new Room());
  const audioSessionRef = useRef<AudioSessionLike | null>(null);

  const getAudioSession = useCallback((): AudioSessionLike | null => {
    if (audioSessionRef.current) return audioSessionRef.current;
    if (Platform.OS === 'web') return null;
    try {
      // Import dynamique pour éviter le chargement côté web/SSR de modules
      // natifs qui appellent requireNativeComponent.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { AudioSession } = require('@livekit/react-native');
      audioSessionRef.current = AudioSession;
      return AudioSession;
    } catch {
      return null;
    }
  }, []);

  const [connecting, setConnecting] = useState(false);
  const [connected, setConnected] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(false);
  const [error, setError] = useState('');

  const mountedRef = useRef(true);
  const audioSessionStartedRef = useRef(false);
  const connectAttemptRef = useRef(false);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const fatalRef = useRef(false);

  const clearReconnectionTimer = useCallback(() => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  const stopAudioSession = useCallback(async () => {
    if (!audioSessionStartedRef.current) return;
    audioSessionStartedRef.current = false;
    const AudioSession = getAudioSession();
    if (!AudioSession) return;
    try {
      await AudioSession.stopAudioSession();
    } catch (e) {
      if (__DEV__) {
         
        console.warn('[Yacu LiveKit] audio session cleanup failed:', e);
      }
    }
  }, [getAudioSession]);

  const disconnect = useCallback(async () => {
    clearReconnectionTimer();
    try {
      if (room.state !== 'disconnected') {
        await room.disconnect();
      }
    } catch (e) {
      if (__DEV__) {
         
        console.warn('[Yacu LiveKit] disconnect failed:', e);
      }
    } finally {
      await stopAudioSession();
      if (mountedRef.current) {
        setConnected(false);
        setReconnecting(false);
      }
    }
  }, [room, stopAudioSession, clearReconnectionTimer]);

  const handleFatalDisconnect = useCallback(
    async (message: string) => {
      if (fatalRef.current) return;
      fatalRef.current = true;

      clearReconnectionTimer();
      await disconnect();

      if (mountedRef.current) {
        setError(message);
        setReconnecting(false);
        onFatalDisconnect(message);
      }
    },
    [disconnect, clearReconnectionTimer, onFatalDisconnect]
  );

  const connect = useCallback(async () => {
    if (
      !callId ||
      !conversationId ||
      connectAttemptRef.current ||
      fatalRef.current ||
      !mountedRef.current
    ) {
      return;
    }

    connectAttemptRef.current = true;
    if (mountedRef.current) setConnecting(true);

    try {
      const connection = await getLiveKitConnection(
        callId,
        conversationId
      );
      if (!mountedRef.current || fatalRef.current) return;

      let permission = await getRecordingPermissionsAsync();
      if (!permission.granted) {
        permission = await requestRecordingPermissionsAsync();
      }
      if (!mountedRef.current || fatalRef.current) return;
      if (!permission.granted) {
        throw new Error('Permission microphone refusée.');
      }

      const AudioSession = getAudioSession();

      if (AudioSession) {
        await AudioSession.startAudioSession();
        audioSessionStartedRef.current = true;
        if (!mountedRef.current || fatalRef.current) {
          await stopAudioSession();
          return;
        }
      } else if (Platform.OS !== 'web') {
        throw new Error("Session audio indisponible.");
      }

      await room.connect(connection.url, connection.token);
      if (!mountedRef.current || fatalRef.current) {
        await disconnect();
        return;
      }

      await room.localParticipant.setMicrophoneEnabled(true);
      if (!mountedRef.current || fatalRef.current) {
        await disconnect();
        return;
      }

      if (mountedRef.current) {
        setConnected(true);
        setMuted(false);
        setError('');
      }
    } catch (e) {
      const message =
        e instanceof Error
          ? e.message
          : "Impossible de rejoindre l'appel.";
      if (mountedRef.current) {
        setError(message);
        await disconnect();
      }
    } finally {
      if (mountedRef.current) setConnecting(false);
      connectAttemptRef.current = false;
    }
  }, [
    callId,
    conversationId,
    room,
    disconnect,
    stopAudioSession,
    getAudioSession,
  ]);

  // Réinitialisation complète à chaque nouvel appel. Le cleanup déconnecte la
  // room de l'appel précédent, puis le corps de l'effet remet à zéro les flags
  // et les états affichés.
  useEffect(() => {
    mountedRef.current = true;
    fatalRef.current = false;
    connectAttemptRef.current = false;
    if (mountedRef.current) {
      setConnecting(false);
      setConnected(false);
      setReconnecting(false);
      setMuted(false);
      setSpeakerOn(false);
      setError('');
    }

    return () => {
      mountedRef.current = false;
      fatalRef.current = true;
      clearReconnectionTimer();
      void disconnect();
      void stopAudioSession();
    };
  }, [callId, disconnect, stopAudioSession, clearReconnectionTimer]);

  useEffect(() => {
    if (!shouldConnect || !callId || !conversationId) return;

    // La connexion est déclenchée par une transition externe (statut d'appel).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void connect();
  }, [shouldConnect, callId, conversationId, connect]);

  useEffect(() => {
    const handleParticipantConnected = () => {
      if (mountedRef.current) setConnected(true);
    };

    const handleParticipantDisconnected = () => {
      if (room.remoteParticipants.size === 0 && mountedRef.current) {
        setConnected(false);
      }
    };

    const handleReconnecting = () => {
      clearReconnectionTimer();
      if (mountedRef.current) setReconnecting(true);
      reconnectTimerRef.current = setTimeout(() => {
        void handleFatalDisconnect('Connexion perdue.');
      }, RECONNECTION_TIMEOUT_MS);
    };

    const handleReconnected = () => {
      clearReconnectionTimer();
      if (mountedRef.current) {
        setReconnecting(false);
        setConnected(true);
      }
    };

    const handleDisconnected = () => {
      if (mountedRef.current && !fatalRef.current) {
        setConnected(false);
        if (reconnecting) {
          void handleFatalDisconnect('Connexion perdue.');
        }
      }
    };

    room.on(RoomEvent.ParticipantConnected, handleParticipantConnected);
    room.on(
      RoomEvent.ParticipantDisconnected,
      handleParticipantDisconnected
    );
    room.on(RoomEvent.Reconnecting, handleReconnecting);
    room.on(RoomEvent.Reconnected, handleReconnected);
    room.on(RoomEvent.Disconnected, handleDisconnected);

    return () => {
      room.off(RoomEvent.ParticipantConnected, handleParticipantConnected);
      room.off(
        RoomEvent.ParticipantDisconnected,
        handleParticipantDisconnected
      );
      room.off(RoomEvent.Reconnecting, handleReconnecting);
      room.off(RoomEvent.Reconnected, handleReconnected);
      room.off(RoomEvent.Disconnected, handleDisconnected);
    };
  }, [room, callId, reconnecting, handleFatalDisconnect, clearReconnectionTimer]);

  const toggleMute = useCallback(async () => {
    if (!connected || !mountedRef.current || fatalRef.current) return;

    const nextMuted = !muted;
    try {
      await room.localParticipant.setMicrophoneEnabled(!nextMuted);
      if (mountedRef.current) setMuted(nextMuted);
    } catch {
      if (mountedRef.current) setError('Impossible de modifier le microphone.');
    }
  }, [connected, muted, room]);

  const toggleSpeaker = useCallback(async () => {
    if (!connected || !mountedRef.current || fatalRef.current) return;

    const nextSpeakerOn = !speakerOn;
    try {
      const AudioSession = getAudioSession();
      if (!AudioSession) return;
      const outputs = await AudioSession.getAudioOutputs();
      const target =
        Platform.OS === 'ios'
          ? nextSpeakerOn
            ? 'force_speaker'
            : 'default'
          : nextSpeakerOn
            ? 'speaker'
            : 'earpiece';
      if (outputs.includes(target)) {
        await AudioSession.selectAudioOutput(target);
      }
      if (mountedRef.current) setSpeakerOn(nextSpeakerOn);
    } catch {
      if (mountedRef.current) setError('Impossible de modifier le haut-parleur.');
    }
  }, [connected, speakerOn, getAudioSession]);

  return {
    room,
    connecting,
    connected,
    reconnecting,
    muted,
    speakerOn,
    error,
    connect,
    disconnect,
    toggleMute,
    toggleSpeaker,
  };
}
