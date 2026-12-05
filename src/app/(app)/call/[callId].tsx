import Avatar from '@/components/ui/Avatar';

import {
  getCallWithParticipant,
  markCallMissed,
  updateCallStatus,
} from '@/services/call.service';

import { supabase } from '@/lib/supabase';
import { getLiveKitConnection } from '@/services/livekit.service';
import { colors } from '@/theme/tokens';

import { Ionicons } from '@expo/vector-icons';

import {
  AudioSession,
  registerGlobals,
} from '@livekit/react-native';

// 1. AJOUT DE getRecordingPermissionsAsync ICI
import { getRecordingPermissionsAsync, requestRecordingPermissionsAsync } from 'expo-audio';

import { useLocalSearchParams, useRouter } from 'expo-router';

import { Room, RoomEvent } from 'livekit-client';

const [remoteParticipantCount, setRemoteParticipantCount] = useState(0);

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';



// IMPORTANT: This file is for native platforms.
// Never import it from a shared Web layout.
registerGlobals();

const CALL_TIMEOUT_MS = 45 * 1000;

export default function CallScreen() {
  const router = useRouter();

  const { callId, conversationId } = useLocalSearchParams<{
    callId: string;
    conversationId: string;
  }>();

  const [ending, setEnding] = useState(false);
  const [connecting, setConnecting] = useState(true);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState('');

  const [participantName, setParticipantName] = useState('Appel');
  const [participantAvatar, setParticipantAvatar] =
    useState<string | null>(null);

  const [callDuration, setCallDuration] = useState(0);
  const [muted, setMuted] = useState(false);
  const [callStatus, setCallStatus] = useState<string | null>(null);

  // One LiveKit Room per screen instance.
  const room = useMemo(() => new Room(), []);

  // Lifecycle and navigation protection.
  const mountedRef = useRef(false);
  const hasNavigatedRef = useRef(false);
  const isLeavingRef = useRef(false);

  // Prevent duplicate call initialization.
  const startAttemptRef = useRef(false);

  // Audio session state.
  const audioSessionStartedRef = useRef(false);

  /**
   * Check whether the screen can still perform operations.
   */
  const canContinue = useCallback(() => {
    return mountedRef.current && !isLeavingRef.current;
  }, []);

  /**
   * Stop the audio session safely.
   */
  const stopAudioSession = useCallback(async () => {
    if (!audioSessionStartedRef.current) return;

    // Prevent concurrent cleanup attempts.
    audioSessionStartedRef.current = false;

    try {
      await AudioSession.stopAudioSession();
    } catch (error) {
      console.warn('LiveKit audio session cleanup failed:', error);
    }
  }, []);

  /**
   * Disconnect LiveKit and stop the audio session.
   */
  const disconnectCall = useCallback(async () => {
    try {
      if (room.state !== 'disconnected') {
        await room.disconnect();
      }
    } catch (error) {
      console.warn('LiveKit disconnect failed:', error);
    } finally {
      await stopAudioSession();
    }
  }, [room, stopAudioSession]);

  /**
   * Navigate back only once.
   */
  const exitScreen = useCallback(() => {
    if (hasNavigatedRef.current) return;

    hasNavigatedRef.current = true;

    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(app)/(tabs)/chats');
    }
  }, [router]);

  /**
   * Initialize and connect the LiveKit call.
   */
  const startCall = useCallback(async () => {
    if (
      !callId ||
      !conversationId ||
      startAttemptRef.current ||
      !canContinue()
    ) {
      return;
    }

    startAttemptRef.current = true;

    try {
      // 1. Retrieve the call and participant.
      const { call, participant } =
        await getCallWithParticipant(callId);

      if (!canContinue()) return;

      setParticipantName(participant.fullName || 'Appel');
      setParticipantAvatar(participant.avatarUrl);
      setCallStatus(call.status);

      // 2. Validate call status.
      if (
        call.status !== 'ringing' &&
        call.status !== 'accepted'
      ) {
        throw new Error('Cet appel n’est plus actif.');
      }

      // 3. Request microphone permission (CORRIGÉ ICI)
      let permission = await getRecordingPermissionsAsync();
      
      if (!permission.granted) {
        permission = await requestRecordingPermissionsAsync();
      }

      if (!canContinue()) return;

      if (!permission.granted) {
        throw new Error(
          'Permission microphone refusée. Autorisez le microphone pour appeler.'
        );
      }

      // 4. Retrieve LiveKit connection credentials.
      const connection = await getLiveKitConnection(
        callId,
        conversationId
      );

      if (!canContinue()) return;

      // 5. Start native audio session before connecting.
      await AudioSession.startAudioSession();

      audioSessionStartedRef.current = true;

      if (!canContinue()) {
        await stopAudioSession();
        return;
      }

      // 6. Connect to LiveKit.
      await room.connect(
        connection.url,
        connection.token
      );

      // The user may have ended the call while connecting.
      if (!canContinue()) {
        await disconnectCall();
        return;
      }

      // 7. Enable microphone.
      await room.localParticipant.setMicrophoneEnabled(true);

      if (!canContinue()) {
        await disconnectCall();
        return;
      }

      setMuted(false);

    } catch (e) {
      const message =
        e instanceof Error
          ? e.message
          : 'Impossible de rejoindre l’appel.';

      if (canContinue()) {
        setError(message);
      }

      // Clean up partially initialized connections.
      await disconnectCall();

    } finally {
      if (mountedRef.current) {
        setConnecting(false);
      }
      // CORRIGÉ : Permet de réessayer si l'appel a échoué
      startAttemptRef.current = false;
    }
  }, [
    callId,
    conversationId,
    canContinue,
    room,
    disconnectCall,
    stopAudioSession,
  ]);

  /**
   * Initialize screen lifecycle.
   */
  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
      isLeavingRef.current = true;
      hasNavigatedRef.current = true;

      void disconnectCall();
    };
  }, [disconnectCall]);

  /**
   * Start the call when the screen opens.
   */
  useEffect(() => {
    if (!callId || !conversationId) {
      exitScreen();
      return;
    }

    const timer = setTimeout(() => {
      void startCall();
    }, 0);

    return () => clearTimeout(timer);
  }, [
    callId,
    conversationId,
    startCall,
    exitScreen,
  ]);

  /**
   * Listen for LiveKit disconnections.
   */
  useEffect(() => {
    const handleDisconnected = () => {
      if (!mountedRef.current) return;

      setConnected(false);
      setMuted(false);

      if (isLeavingRef.current) {
        exitScreen();
      } else {
        setError(
          'La connexion à l’appel a été interrompue.'
        );

        void stopAudioSession();
      }
    };

    room.on(
      RoomEvent.Disconnected,
      handleDisconnected
    );

    return () => {
      room.off(
        RoomEvent.Disconnected,
        handleDisconnected
      );
    };
  }, [room, exitScreen, stopAudioSession]);

  /**
   * Listen for call status updates from Supabase.
   */
  useEffect(() => {
    if (!callId) return;

    const channel = supabase
      .channel(`call-status:${callId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'calls',
          filter: `id=eq.${callId}`,
        },
        (payload) => {
          if (!mountedRef.current) return;

          const updatedCall = payload.new as {
            status: string;
          };

          setCallStatus(updatedCall.status);

          const terminalStatuses = [
            'declined',
            'cancelled',
            'missed',
            'ended',
            'failed',
          ];

          if (
            terminalStatuses.includes(updatedCall.status)
          ) {
            isLeavingRef.current = true;

            void disconnectCall();
            exitScreen();
          }
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [
    callId,
    disconnectCall,
    exitScreen,
  ]);

  /**
   * Handle unanswered calls.
   */
  useEffect(() => {
    if (
      !callId ||
      connected ||
      error ||
      callStatus !== 'ringing'
    ) {
      return;
    }

    const timer = setTimeout(async () => {
      try {
        await markCallMissed(callId);

        if (!mountedRef.current) return;

        isLeavingRef.current = true;

        await disconnectCall();
        exitScreen();

      } catch (e) {
        if (mountedRef.current) {
          setError(
            e instanceof Error
              ? e.message
              : 'Impossible de terminer le délai de sonnerie.'
          );
        }
      }
    }, CALL_TIMEOUT_MS);

    return () => clearTimeout(timer);
  }, [
    callId,
    callStatus,
    connected,
    error,
    disconnectCall,
    exitScreen,
  ]);

  /**
   * Call duration counter.
   */
  useEffect(() => {
    if (!connected) return;

    const timer = setInterval(() => {
      setCallDuration((value) => value + 1);
    }, 1000);

    return () => clearInterval(timer);
  }, [connected]);


  useEffect(() => {
  const handleParticipantConnected = () => {
    // Un nouvel utilisateur a rejoint la room
    setRemoteParticipantCount(room.remoteParticipants.size);
    // On lance le chrono ici !
  };

  const handleParticipantDisconnected = () => {
    // Un utilisateur a quitté la room
    const count = room.remoteParticipants.size;
    setRemoteParticipantCount(count);
    
    // Si plus personne n'est là, on peut arrêter le chrono
    if (count === 0) {
      setConnected(false);
    }
  };

  room.on(RoomEvent.ParticipantConnected, handleParticipantConnected);
  room.on(RoomEvent.ParticipantDisconnected, handleParticipantDisconnected);

  return () => {
    room.off(RoomEvent.ParticipantConnected, handleParticipantConnected);
    room.off(RoomEvent.ParticipantDisconnected, handleParticipantDisconnected);
  };
  }, [room]);

  /**
   * Toggle microphone.
   */
  const toggleMute = useCallback(async () => {
    if (!connected || ending || !canContinue()) return;

    const nextMuted = !muted;

    try {
      await room.localParticipant.setMicrophoneEnabled(
        !nextMuted
      );

      if (canContinue()) {
        setMuted(nextMuted);
      }

    } catch {
      if (canContinue()) {
        setError(
          'Impossible de modifier le microphone.'
        );
      }
    }
  }, [
    connected,
    ending,
    muted,
    room,
    canContinue,
  ]);

  /**
   * End the call.
   */
  const endCall = useCallback(async () => {
    if (!callId || ending || !canContinue()) return;

    setEnding(true);

    // Prevent ongoing initialization from continuing.
    isLeavingRef.current = true;

    try {
      await updateCallStatus(
        callId,
        connected ? 'ended' : 'cancelled'
      );

      await disconnectCall();

      exitScreen();

    } catch (e) {
      if (mountedRef.current) {
        isLeavingRef.current = false;

        setError(
          e instanceof Error
            ? e.message
            : "Impossible de terminer l'appel."
        );
      }

    } finally {
      if (mountedRef.current) {
        setEnding(false);
      }
    }
  }, [
    callId,
    ending,
    connected,
    canContinue,
    disconnectCall,
    exitScreen,
  ]);

  /**
   * Format call duration.
   */
  const formatDuration = (seconds: number) => {
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;

    return `${minutes}:${remainingSeconds
      .toString()
      .padStart(2, '0')}`;
  };

  return (
    <View style={styles.container}>
      <View style={styles.center}>
        <Avatar
          name={participantName}
          uri={participantAvatar}
          size={96}
        />

        <Text style={styles.title}>
          {participantName}
        </Text>

        {connecting ? (
          <>
            <Text style={styles.subtitle}>
              Connexion à l’appel…
            </Text>

            <ActivityIndicator
              color={colors.accent}
              size="large"
            />
          </>
        ) : error ? (
          <Text style={styles.error}>
            {error}
          </Text>
        ) : connected ? (
          <Text style={styles.subtitle}>
            Appel connecté • {formatDuration(callDuration)}
          </Text>
        ) : (
          <Text style={styles.subtitle}>
            Sonnerie…
          </Text>
        )}

        <View style={styles.actions}>
          {/* Microphone */}
          <Pressable
            style={[
              styles.controlButton,
              muted && styles.controlButtonActive,
              (!connected || ending) && styles.disabledButton,
            ]}
            onPress={toggleMute}
            disabled={!connected || ending}
            accessibilityRole="button"
            accessibilityLabel={
              muted
                ? 'Activer le microphone'
                : 'Désactiver le microphone'
            }
          >
            <Ionicons
              name={muted ? 'mic-off' : 'mic'}
              size={26}
              color="#FFFFFF"
            />
          </Pressable>

          {/* End call */}
          <Pressable
            style={styles.endButton}
            onPress={endCall}
            disabled={ending}
            accessibilityRole="button"
            accessibilityLabel="Terminer l'appel"
          >
            {ending ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Ionicons
                name="close"
                size={30}
                color="#FFFFFF"
              />
            )}
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#081426',
  },

  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 18,
    paddingHorizontal: 30,
  },

  title: {
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '700',
  },

  subtitle: {
    color: '#A8B6C8',
    fontSize: 16,
    textAlign: 'center',
  },

  error: {
    color: '#FF8A32',
    fontSize: 14,
    textAlign: 'center',
  },

  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 24,
    marginTop: 40,
  },

  controlButton: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#1E3A5F',
    alignItems: 'center',
    justifyContent: 'center',
  },

  controlButtonActive: {
    backgroundColor: '#EF4444',
  },

  disabledButton: {
    opacity: 0.45,
  },

  endButton: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
  },
});


