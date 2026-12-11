import { getLiveKitConnection } from '@/services/livekit.service';
import { AudioSession } from '@livekit/react-native';
import {
  getRecordingPermissionsAsync,
  requestRecordingPermissionsAsync,
} from 'expo-audio';
import { Room, RoomEvent } from 'livekit-client';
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

export type UseLiveKitRoomResult = {
  room: Room;
  connecting: boolean;
  connected: boolean;
  reconnecting: boolean;
  muted: boolean;
  error: string;
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
  toggleMute: () => Promise<void>;
};

const RECONNECTION_TIMEOUT_MS = 25 * 1000;

/**
 * Gère le cycle de vie d'une room LiveKit : création, connexion,
 * audio session, micro, événements et nettoyage.
 */
export function useLiveKitRoom({
  callId,
  conversationId,
  connect: shouldConnect,
  onFatalDisconnect,
}: UseLiveKitRoomOptions): UseLiveKitRoomResult {
  const [room] = useState(() => new Room());

  const [connecting, setConnecting] = useState(false);
  const [connected, setConnected] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [muted, setMuted] = useState(false);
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
    try {
      await AudioSession.stopAudioSession();
    } catch (e) {
      console.warn('[Yacu LiveKit] audio session cleanup failed:', e);
    }
  }, []);

  const disconnect = useCallback(async () => {
    clearReconnectionTimer();
    try {
      if (room.state !== 'disconnected') {
        await room.disconnect();
      }
    } catch (e) {
      console.warn('[Yacu LiveKit] disconnect failed:', e);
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

      await AudioSession.startAudioSession();
      audioSessionStartedRef.current = true;
      if (!mountedRef.current || fatalRef.current) {
        await stopAudioSession();
        return;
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
  ]);

  useEffect(() => {
    mountedRef.current = true;
    fatalRef.current = false;

    return () => {
      mountedRef.current = false;
      fatalRef.current = true;
      clearReconnectionTimer();
      void disconnect();
      void stopAudioSession();
    };
  }, [disconnect, stopAudioSession, clearReconnectionTimer]);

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
  }, [room, reconnecting, handleFatalDisconnect, clearReconnectionTimer]);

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

  return {
    room,
    connecting,
    connected,
    reconnecting,
    muted,
    error,
    connect,
    disconnect,
    toggleMute,
  };
}
