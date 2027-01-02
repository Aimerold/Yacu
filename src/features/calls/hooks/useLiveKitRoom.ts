import { getLiveKitConnection } from '@/services/livekit.service';
import {
  getCameraPermissionsAsync,
  requestCameraPermissionsAsync,
} from 'expo-image-picker';
import {
  getRecordingPermissionsAsync,
  requestRecordingPermissionsAsync,
} from 'expo-audio';
import {
  LocalVideoTrack,
  Room,
  RoomEvent,
  Track,
} from 'livekit-client';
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
  /** Mode vidéo : publie et affiche la caméra locale. */
  isVideoCall?: boolean;
  /** Déclenché quand la connexion doit être tentée. */
  connect: boolean;
  /** Appelé quand une déconnexion fatale est détectée (réseau, permission refusée…). */
  onFatalDisconnect: (error: string) => void;
};

export type ConnectOptions = {
  /** Active la caméra dès la connexion. Par défaut true pour les appels vidéo. */
  camera?: boolean;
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
  /** True once the local participant has successfully joined the LiveKit room and enabled the microphone. */
  inRoom: boolean;
  reconnecting: boolean;
  muted: boolean;
  speakerOn: boolean;
  cameraEnabled: boolean;
  facingMode: 'user' | 'environment';
  error: string;
  connect: (opts?: ConnectOptions) => Promise<void>;
  disconnect: () => Promise<void>;
  toggleMute: () => Promise<void>;
  toggleSpeaker: () => Promise<void>;
  toggleCamera: () => Promise<void>;
  switchCamera: () => Promise<void>;
};

const RECONNECTION_TIMEOUT_MS = 25 * 1000;

/**
 * Gère le cycle de vie d'une room LiveKit : création, connexion,
 * audio session, micro, caméra, événements et nettoyage.
 *
 * L'instance de Room est reconstruite à chaque changement de `callId` et les
 * états internes sont réinitialisés, afin qu'un nouvel appel ne puisse jamais
 * réutiliser la connexion ou les flags de l'appel précédent.
 */
export function useLiveKitRoom({
  callId,
  conversationId,
  isVideoCall = false,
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
  const [inRoom, setInRoom] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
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
        setInRoom(false);
        setReconnecting(false);
        setCameraEnabled(false);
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

  const connect = useCallback(
    async (opts?: ConnectOptions) => {
      if (
        !callId ||
        !conversationId ||
        connectAttemptRef.current ||
        fatalRef.current ||
        !mountedRef.current
      ) {
        return;
      }

      const enableCameraOnConnect =
        isVideoCall && opts?.camera !== false;

      connectAttemptRef.current = true;
      if (mountedRef.current) setConnecting(true);

      try {
        const connection = await getLiveKitConnection(
          callId,
          conversationId
        );
        if (!mountedRef.current || fatalRef.current) return;

        let microphonePermission = await getRecordingPermissionsAsync();
        if (!microphonePermission.granted) {
          microphonePermission = await requestRecordingPermissionsAsync();
        }
        if (!mountedRef.current || fatalRef.current) return;
        if (!microphonePermission.granted) {
          throw new Error('Microphone permission denied.');
        }

        let cameraPermissionGranted = false;
        if (enableCameraOnConnect) {
          let cameraPermission = await getCameraPermissionsAsync();
          if (!cameraPermission.granted) {
            cameraPermission = await requestCameraPermissionsAsync();
          }
          cameraPermissionGranted = cameraPermission.granted;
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
          throw new Error('Audio session unavailable.');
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
          setInRoom(true);
        }

        if (isVideoCall) {
          if (enableCameraOnConnect && cameraPermissionGranted) {
            await room.localParticipant.setCameraEnabled(true, {
              facingMode,
            });
            if (!mountedRef.current || fatalRef.current) {
              await disconnect();
              return;
            }
            if (mountedRef.current) setCameraEnabled(true);
          } else if (enableCameraOnConnect && !cameraPermissionGranted) {
            if (mountedRef.current) {
              setError(
                'Camera permission denied. Continuing with an audio-only call.'
              );
            }
          }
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
            : 'Unable to join the call.';
        if (mountedRef.current) {
          setError(message);
          await disconnect();
        }
      } finally {
        if (mountedRef.current) setConnecting(false);
        connectAttemptRef.current = false;
      }
    },
    [
      callId,
      conversationId,
      isVideoCall,
      facingMode,
      room,
      disconnect,
      stopAudioSession,
      getAudioSession,
    ]
  );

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
      setInRoom(false);
      setReconnecting(false);
      setMuted(false);
      setSpeakerOn(false);
      setCameraEnabled(false);
      setFacingMode('user');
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
        void handleFatalDisconnect('Connection lost.');
      }, RECONNECTION_TIMEOUT_MS);
    };

    const handleReconnected = () => {
      clearReconnectionTimer();
      if (mountedRef.current) {
        setReconnecting(false);
        setConnected(true);
        setInRoom(true);
      }
    };

    const handleDisconnected = () => {
      if (mountedRef.current && !fatalRef.current) {
        setConnected(false);
        setInRoom(false);
        setCameraEnabled(false);
        if (reconnecting) {
          void handleFatalDisconnect('Connection lost.');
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
    if (!inRoom || !mountedRef.current || fatalRef.current) return;

    const nextMuted = !muted;
    try {
      await room.localParticipant.setMicrophoneEnabled(!nextMuted);
      if (mountedRef.current) setMuted(nextMuted);
    } catch {
      if (mountedRef.current) setError('Unable to change the microphone.');
    }
  }, [inRoom, muted, room]);

  const toggleSpeaker = useCallback(async () => {
    if (!inRoom || !mountedRef.current || fatalRef.current) return;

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
      if (mountedRef.current) setError('Unable to change the speaker.');
    }
  }, [inRoom, speakerOn, getAudioSession]);

  const toggleCamera = useCallback(async () => {
    if (!isVideoCall || !inRoom || !mountedRef.current || fatalRef.current) {
      return;
    }

    const nextEnabled = !cameraEnabled;
    try {
      if (nextEnabled) {
        let permission = await getCameraPermissionsAsync();
        if (!permission.granted) {
          permission = await requestCameraPermissionsAsync();
        }
        if (!permission.granted) {
          if (mountedRef.current) {
            setError('Camera permission denied.');
          }
          return;
        }
      }

      await room.localParticipant.setCameraEnabled(nextEnabled, {
        facingMode,
      });
      if (mountedRef.current) setCameraEnabled(nextEnabled);
    } catch {
      if (mountedRef.current) setError('Unable to change the camera.');
    }
  }, [isVideoCall, inRoom, cameraEnabled, facingMode, room]);

  const switchCamera = useCallback(async () => {
    if (!isVideoCall || !inRoom || !mountedRef.current || fatalRef.current) {
      return;
    }

    const nextFacingMode = facingMode === 'user' ? 'environment' : 'user';

    try {
      const publication = room.localParticipant.getTrackPublication(
        Track.Source.Camera
      );
      const track = publication?.track;

      if (track instanceof LocalVideoTrack) {
        await track.restartTrack({ facingMode: nextFacingMode });
      } else {
        await room.localParticipant.setCameraEnabled(false);
        await room.localParticipant.setCameraEnabled(true, {
          facingMode: nextFacingMode,
        });
      }

      if (mountedRef.current) {
        setFacingMode(nextFacingMode);
        setCameraEnabled(true);
      }
    } catch {
      if (mountedRef.current) setError('Unable to switch cameras.');
    }
  }, [isVideoCall, inRoom, facingMode, room]);

  return {
    room,
    connecting,
    connected,
    inRoom,
    reconnecting,
    muted,
    speakerOn,
    cameraEnabled,
    facingMode,
    error,
    connect,
    disconnect,
    toggleMute,
    toggleSpeaker,
    toggleCamera,
    switchCamera,
  };
}
