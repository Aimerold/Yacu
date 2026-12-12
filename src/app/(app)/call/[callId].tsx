import Avatar from '@/components/ui/Avatar';
import { supabase } from '@/lib/supabase';
import {
  endCall,
  getCallWithParticipant,
  updateCallStatus,
  type CallStatus,
} from '@/services/call.service';
import { colors } from '@/theme/tokens';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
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

import { useCallRingtone } from '@/features/calls/hooks/useCallRingtone';
import { useCallStatus } from '@/features/calls/hooks/useCallStatus';
import {
  useLiveKitRoom,
  type UseLiveKitRoomResult,
} from '@/features/calls/hooks/useLiveKitRoom';

export default function CallScreen() {
  const router = useRouter();
  const { callId, conversationId } = useLocalSearchParams<{
    callId: string;
    conversationId: string;
  }>();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [ending, setEnding] = useState(false);
  const [acceptedLocally, setAcceptedLocally] = useState(false);

  const [isCaller, setIsCaller] = useState<boolean | null>(null);
  const [participantName, setParticipantName] = useState('Appel');
  const [participantAvatar, setParticipantAvatar] = useState<string | null>(null);
  const [initialStatus, setInitialStatus] = useState<string | null>(null);

  const [callDuration, setCallDuration] = useState(0);

  const mountedRef = useRef(true);
  const leavingRef = useRef(false);
  const acceptingRef = useRef(false);
  const hasNavigatedRef = useRef(false);

  const exitScreen = useCallback(() => {
    if (hasNavigatedRef.current) return;
    hasNavigatedRef.current = true;
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(app)/(tabs)/chats');
    }
  }, [router]);

  const handleFatalDisconnect = useCallback(
    async (message: string) => {
      if (leavingRef.current || !callId) return;
      leavingRef.current = true;

      try {
        await endCall(callId, 'failed', 'network');
      } catch {
        // On garde le message d'erreur réseau même si la mise à jour échoue.
      }
      if (mountedRef.current) setError(message);
      exitScreen();
    },
    [callId, exitScreen]
  );

  const livekit = useLiveKitRoom({
    callId,
    conversationId,
    connect: false,
    onFatalDisconnect: handleFatalDisconnect,
  });

  const {
    connect: livekitConnect,
    disconnect: livekitDisconnect,
    toggleMute: livekitToggleMute,
    connected: livekitConnected,
    connecting: livekitConnecting,
    reconnecting: livekitReconnecting,
    muted: livekitMuted,
    error: livekitError,
  } = livekit;

  // Refs pour rompre la dépendance circulaire entre les callbacks et les hooks.
  const livekitRef = useRef<UseLiveKitRoomResult>(livekit);
  const ringtoneRef = useRef<{ stop: () => void }>({ stop: () => {} });

  const handleTerminalStatus = useCallback(
    (status: string) => {
      if (leavingRef.current) return;
      leavingRef.current = true;
      ringtoneRef.current.stop();
      livekitRef.current
        .disconnect()
        .finally(() => exitScreen());
    },
    [exitScreen]
  );

  const handleAccepted = useCallback(() => {
    void livekitRef.current.connect();
  }, []);

  const { callStatus, hasAccepted } = useCallStatus({
    callId,
    isCaller,
    initialStatus,
    onTerminal: handleTerminalStatus,
    onAccepted: handleAccepted,
  });

  const hasAcceptedEffective = hasAccepted || acceptedLocally;

  const ringtone = useCallRingtone({
    isCaller,
    callStatus,
  });

  // Synchronise les refs après chaque render pour que les callbacks stables
  // utilisent toujours les instances actuelles.
  useEffect(() => {
    livekitRef.current = livekit;
    ringtoneRef.current = ringtone;
  });

  // Chargement initial : rôle, correspondant et statut de départ.
  useEffect(() => {
    if (!callId || !conversationId) {
      exitScreen();
      return;
    }

    let active = true;

    async function init() {
      try {
        const { call, participant } = await getCallWithParticipant(callId);
        const { data: sessionData } = await supabase.auth.getSession();
        const currentUserId = sessionData.session?.user.id;

        if (!active) return;

        const caller = call.caller_id === currentUserId;
        setIsCaller(caller);
        setParticipantName(participant.fullName || 'Appel');
        setParticipantAvatar(participant.avatarUrl);
        setInitialStatus(call.status);

        if (call.status === 'accepted' || caller) {
          void livekitConnect();
        }
      } catch {
        if (active) {
          setError('Impossible de charger l\'appel.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void init();

    return () => {
      active = false;
    };
  }, [callId, conversationId, livekitConnect, exitScreen]);

  // Chrono : démarre dès que l'appel est accepté.
  useEffect(() => {
    if (!hasAcceptedEffective) return;
    const timer = setInterval(() => {
      setCallDuration((value) => value + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [hasAcceptedEffective]);

  // Marque le démontage pour éviter les mises à jour de state fantômes.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const acceptCall = useCallback(async () => {
    if (!callId || acceptingRef.current || leavingRef.current) {
      console.log('[call] acceptCall ignored:', {
        callId,
        accepting: acceptingRef.current,
        leaving: leavingRef.current,
      });
      return;
    }

    console.log('[call] acceptCall - envoi accepted pour', callId);
    acceptingRef.current = true;

    try {
      await updateCallStatus(callId, 'accepted');
      setAcceptedLocally(true);
      console.log('[call] acceptCall - accepted envoyé pour', callId);
      await livekitConnect();
      console.log('[call] acceptCall - LiveKit connecté pour', callId);
    } catch (e) {
      acceptingRef.current = false;
      console.error('[call] acceptCall failed:', callId, e);
      if (mountedRef.current) {
        setError(
          e instanceof Error
            ? e.message
            : "Impossible d'accepter l'appel."
        );
      }
    }
  }, [callId, livekitConnect]);

  const declineCall = useCallback(async () => {
    if (!callId || leavingRef.current) {
      console.log('[call] declineCall ignored:', {
        callId,
        leaving: leavingRef.current,
      });
      return;
    }

    if (hasAcceptedEffective || livekitConnected) {
      console.log('[call] declineCall ignored: call already accepted', {
        callId,
        hasAcceptedEffective,
        livekitConnected,
      });
      return;
    }

    console.log('[call] declineCall - envoi declined pour', callId);
    leavingRef.current = true;
    ringtone.stop();

    try {
      await endCall(callId, 'declined', 'declined');
      console.log('[call] declineCall - declined envoyé pour', callId);
      await livekitDisconnect();
      exitScreen();
    } catch (e) {
      if (mountedRef.current) {
        leavingRef.current = false;
        setError(
          e instanceof Error
            ? e.message
            : "Impossible de refuser l'appel."
        );
      }
    }
  }, [
    callId,
    hasAcceptedEffective,
    livekitConnected,
    ringtone,
    livekitDisconnect,
    exitScreen,
  ]);

  const handleEndCall = useCallback(async () => {
    if (!callId || ending || leavingRef.current) {
      console.log('[call] handleEndCall ignored:', {
        callId,
        ending,
        leaving: leavingRef.current,
      });
      return;
    }

    console.log('[call] handleEndCall - démarré pour', callId);
    setEnding(true);
    leavingRef.current = true;
    ringtone.stop();

    let status: CallStatus = 'declined';
    let reason: 'hangup' | 'missed' | 'cancelled' | 'declined' = 'declined';

    if (hasAcceptedEffective || livekitConnected) {
      status = 'ended';
      reason = 'hangup';
    } else if (isCaller && callStatus === 'ringing') {
      status = 'missed';
      reason = 'cancelled';
    } else {
      status = 'declined';
      reason = 'declined';
    }

    console.log('[call] handleEndCall - résolution:', {
      callId,
      status,
      reason,
      hasAcceptedEffective,
      livekitConnected,
      isCaller,
      callStatus,
    });

    try {
      await endCall(callId, status, reason);
      console.log('[call] handleEndCall - terminé:', { callId, status });
      await livekitDisconnect();
      exitScreen();
    } catch (e) {
      if (mountedRef.current) {
        leavingRef.current = false;
        setError(
          e instanceof Error
            ? e.message
            : "Impossible de terminer l'appel."
        );
      }
    } finally {
      if (mountedRef.current) setEnding(false);
    }
  }, [
    callId,
    ending,
    hasAcceptedEffective,
    isCaller,
    callStatus,
    ringtone,
    livekitConnected,
    livekitDisconnect,
    exitScreen,
  ]);

  const statusText = useMemo(() => {
    if (livekitConnecting || loading) return "Connexion à l'appel…";
    if (error || livekitError) return error || livekitError;
    if (livekitReconnecting) return 'Reconnexion…';
    if (hasAcceptedEffective) {
      const minutes = Math.floor(callDuration / 60);
      const seconds = callDuration % 60;
      const duration = `${minutes}:${seconds.toString().padStart(2, '0')}`;
      return `Appel en cours • ${duration}`;
    }
    if (isCaller) return 'Sonnerie…';
    return 'Appel entrant…';
  }, [
    livekitConnecting,
    livekitReconnecting,
    livekitError,
    error,
    hasAcceptedEffective,
    callDuration,
    isCaller,
    loading,
  ]);

  const showIncomingControls =
    isCaller === false &&
    callStatus === 'ringing' &&
    !hasAcceptedEffective &&
    !livekitConnecting &&
    !livekitConnected;

  const showActiveControls =
    isCaller === true || hasAcceptedEffective || livekitConnected;

  return (
    <View style={styles.container}>
      <View style={styles.center}>
        <Avatar name={participantName} uri={participantAvatar} size={96} />
        <Text style={styles.title}>{participantName}</Text>

        {livekitConnecting || livekitReconnecting || loading ? (
          <>
            <Text style={styles.subtitle}>{statusText}</Text>
            <ActivityIndicator color={colors.accent} size="large" />
          </>
        ) : error || livekitError ? (
          <Text style={styles.error}>{error || livekitError}</Text>
        ) : (
          <Text style={styles.subtitle}>{statusText}</Text>
        )}

        <View style={styles.actions}>
          {showIncomingControls && (
            <>
              <Pressable
                style={styles.declineButton}
                onPress={declineCall}
                accessibilityLabel="Refuser"
                testID="decline-button"
              >
                <Ionicons name="close" size={30} color="#FFFFFF" />
              </Pressable>
              <Pressable
                style={styles.acceptButton}
                onPress={acceptCall}
                accessibilityLabel="Accepter"
                testID="accept-button"
              >
                <Ionicons name="call" size={30} color="#081426" />
              </Pressable>
            </>
          )}

          {showActiveControls && (
            <>
              <Pressable
                style={[
                  styles.controlButton,
                  livekitMuted && styles.controlButtonActive,
                  (!livekitConnected || ending) && styles.disabledButton,
                ]}
                onPress={livekitToggleMute}
                disabled={!livekitConnected || ending}
                accessibilityLabel="Microphone"
                testID="mute-button"
              >
                <Ionicons
                  name={livekitMuted ? 'mic-off' : 'mic'}
                  size={26}
                  color="#FFFFFF"
                />
              </Pressable>

              <Pressable
                style={styles.endButton}
                onPress={handleEndCall}
                disabled={ending}
                accessibilityLabel="Raccrocher"
                testID="end-button"
              >
                {ending ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Ionicons name="close" size={30} color="#FFFFFF" />
                )}
              </Pressable>
            </>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#081426' },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 18,
    paddingHorizontal: 30,
  },
  title: { color: '#FFFFFF', fontSize: 24, fontWeight: '700' },
  subtitle: { color: '#A8B6C8', fontSize: 16, textAlign: 'center' },
  error: { color: '#FF8A32', fontSize: 14, textAlign: 'center' },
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
  controlButtonActive: { backgroundColor: '#EF4444' },
  disabledButton: { opacity: 0.45 },
  endButton: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
  },
  declineButton: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
  },
  acceptButton: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#4ADE80',
    alignItems: 'center',
    justifyContent: 'center',
  },
});



