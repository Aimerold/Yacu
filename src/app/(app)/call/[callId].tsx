import Avatar from '@/components/ui/Avatar';
import { supabase } from '@/lib/supabase';
import {
  getCallWithParticipant,
  markCallMissed,
  updateCallStatus,
} from '@/services/call.service';
import { getLiveKitConnection } from '@/services/livekit.service';
import { colors } from '@/theme/tokens';
import { Ionicons } from '@expo/vector-icons';
import {
  AudioSession,
  registerGlobals,
} from '@livekit/react-native';
import {
  createAudioPlayer,
  getRecordingPermissionsAsync,
  requestRecordingPermissionsAsync,
  type AudioPlayer,
} from 'expo-audio';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Room, RoomEvent } from 'livekit-client';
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

registerGlobals();

const CALL_TIMEOUT_MS = 45 * 1000;

export default function CallScreen() {
  const router = useRouter();
  const { callId, conversationId } = useLocalSearchParams<{
    callId: string;
    conversationId: string;
  }>();

  const [ending, setEnding] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState('');
  const [callStatus, setCallStatus] = useState<string | null>(null);
  
  const [isCaller, setIsCaller] = useState<boolean | null>(null);
  const [hasAccepted, setHasAccepted] = useState(false);

  const [participantName, setParticipantName] = useState('Appel');
  const [participantAvatar, setParticipantAvatar] = useState<string | null>(null);

  const [callDuration, setCallDuration] = useState(0);
  const [muted, setMuted] = useState(false);
  const [isAccepted, setIsAccepted] = useState(false);

  const ringtonePlayerRef = useRef<AudioPlayer | null>(null);
  const ringtonePlayingRef = useRef(false);

  const room = useMemo(() => new Room(), []);
  const mountedRef = useRef(false);
  const hasNavigatedRef = useRef(false);
  const isLeavingRef = useRef(false);
  const startAttemptRef = useRef(false);
  const audioSessionStartedRef = useRef(false);

  const canContinue = useCallback(() => {
    return mountedRef.current && !isLeavingRef.current;
  }, []);

  const stopAudioSession = useCallback(async () => {
    if (!audioSessionStartedRef.current) return;
    audioSessionStartedRef.current = false;
    try {
      await AudioSession.stopAudioSession();
    } catch (error) {
      console.warn('LiveKit audio session cleanup failed:', error);
    }
  }, []);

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

  const exitScreen = useCallback(() => {
    if (hasNavigatedRef.current) return;
    hasNavigatedRef.current = true;
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(app)/(tabs)/chats');
    }
  }, [router]);

  const connectToLiveKit = useCallback(async () => {
    if (
      !callId ||
      !conversationId ||
      startAttemptRef.current ||
      !canContinue()
    ) {
      return;
    }

    startAttemptRef.current = true;
    setConnecting(true);

    try {
      const { call, participant } = await getCallWithParticipant(callId);
      if (!canContinue()) return;

      setParticipantName(participant.fullName || 'Appel');
      setParticipantAvatar(participant.avatarUrl);

      if (call.status !== 'ringing' && call.status !== 'accepted') {
        throw new Error('Cet appel n’est plus actif.');
      }

      let permission = await getRecordingPermissionsAsync();
      if (!permission.granted) {
        permission = await requestRecordingPermissionsAsync();
      }
      if (!canContinue()) return;
      if (!permission.granted) {
        throw new Error('Permission microphone refusée.');
      }

      const connection = await getLiveKitConnection(callId, conversationId);
      if (!canContinue()) return;

      await AudioSession.startAudioSession();
      audioSessionStartedRef.current = true;

      if (!canContinue()) {
        await stopAudioSession();
        return;
      }

      await room.connect(connection.url, connection.token);
      if (!canContinue()) {
        await disconnectCall();
        return;
      }

      await room.localParticipant.setMicrophoneEnabled(true);
      if (!canContinue()) {
        await disconnectCall();
        return;
      }

      setMuted(false);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Impossible de rejoindre l’appel.';
      if (canContinue()) setError(message);
      await disconnectCall();
    } finally {
      if (mountedRef.current) setConnecting(false);
      startAttemptRef.current = false;
    }
  }, [callId, conversationId, canContinue, room, disconnectCall, stopAudioSession]);

  // ✅ Chargement initial : déterminer le rôle et se connecter si nécessaire
  useEffect(() => {
    if (!callId || !conversationId) {
      exitScreen();
      return;
    }

    let active = true;

    async function init() {
      try {
        const { call } = await getCallWithParticipant(callId);
        const { data: sessionData } = await supabase.auth.getSession();
        const currentUserId = sessionData.session?.user.id;

        if (!active) return;

        const caller = call.caller_id === currentUserId;
        setIsCaller(caller);
        setCallStatus(call.status);

        if (call.status === 'accepted') {
          setHasAccepted(true);
          setIsAccepted(true);
          await connectToLiveKit();
        } else if (caller) {
          await connectToLiveKit();
        } else {
          setConnecting(false);
        }
      } catch {
        if (active) {
          setError('Impossible de charger l’appel.');
          setConnecting(false);
        }
      }
    }

    void init();

    return () => {
      active = false;
    };
  }, [callId, conversationId, connectToLiveKit, exitScreen]);

  useEffect(() => {
    mountedRef.current = true;

    const player = createAudioPlayer(require('@/assets/sounds/ringtone.mp3'));
    player.loop = true;
    ringtonePlayerRef.current = player;

    return () => {
      mountedRef.current = false;
      isLeavingRef.current = true;
      hasNavigatedRef.current = true;
      player.pause();
      player.remove();
      ringtonePlayerRef.current = null;
      void disconnectCall();
    };
  }, [disconnectCall]);

  // ✅ Écouter les changements de statut
  useEffect(() => {
    if (!callId) return;

    const channel = supabase
      .channel(`call-status:${callId}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'calls', filter: `id=eq.${callId}` },
        (payload) => {
          if (!mountedRef.current) return;
          const updatedCall = payload.new as { status: string };
          setCallStatus(updatedCall.status);

          const terminalStatuses = ['declined', 'cancelled', 'missed', 'ended', 'failed'];
          if (terminalStatuses.includes(updatedCall.status)) {
            isLeavingRef.current = true;
            void disconnectCall();
            exitScreen();
          }

          if (updatedCall.status === 'accepted' && !hasAccepted) {
            setHasAccepted(true);
            setIsAccepted(true);
            void connectToLiveKit();
          }
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [callId, disconnectCall, exitScreen, hasAccepted, connectToLiveKit]);

  // ✅ Timeout pour les appels non répondus
  useEffect(() => {
    if (!callId || connected || error || callStatus !== 'ringing') return;

    const timer = setTimeout(async () => {
      try {
        await markCallMissed(callId);
        if (!mountedRef.current) return;
        isLeavingRef.current = true;
        await disconnectCall();
        exitScreen();
      } catch {
        if (mountedRef.current) setError('Impossible de terminer le délai de sonnerie.');
      }
    }, CALL_TIMEOUT_MS);

    return () => clearTimeout(timer);
  }, [callId, callStatus, connected, error, disconnectCall, exitScreen]);

  // ✅ Chrono : démarre dès que l'appel est accepté pour les deux participants
  useEffect(() => {
    if (!isAccepted) return;
    const timer = setInterval(() => setCallDuration((v) => v + 1), 1000);
    return () => clearInterval(timer);
  }, [isAccepted]);

  // ✅ Sonnerie : joue en boucle tant que l'appel sonne, s'arrête dès qu'il est accepté / refusé / annulé / terminé
  useEffect(() => {
    const player = ringtonePlayerRef.current;
    if (!player) return;

    const ringing = callStatus === 'ringing';
    const finished = ['accepted', 'declined', 'cancelled', 'missed', 'ended', 'failed'].includes(
      callStatus ?? ''
    );

    if (finished || !ringing) {
      if (ringtonePlayingRef.current) {
        player.pause();
        ringtonePlayingRef.current = false;
      }
      return;
    }

    if (ringing && !ringtonePlayingRef.current) {
      player.play();
      ringtonePlayingRef.current = true;
    }
  }, [callStatus]);

  // ✅ Détection de connexion du participant distant
  useEffect(() => {
    const handleConnected = () => setConnected(true);
    const handleDisconnected = () => {
      if (room.remoteParticipants.size === 0) setConnected(false);
    };

    room.on(RoomEvent.ParticipantConnected, handleConnected);
    room.on(RoomEvent.ParticipantDisconnected, handleDisconnected);

    return () => {
      room.off(RoomEvent.ParticipantConnected, handleConnected);
      room.off(RoomEvent.ParticipantDisconnected, handleDisconnected);
    };
  }, [room]);

  // ✅ Accepter l'appel (destinataire uniquement)
  const acceptCall = useCallback(async () => {
    if (!callId || !canContinue()) return;
    try {
      setConnecting(true);
      await updateCallStatus(callId, 'accepted');
      setHasAccepted(true);
      setIsAccepted(true);
      await connectToLiveKit();
    } catch (e) {
      if (mountedRef.current) {
        setError(e instanceof Error ? e.message : "Impossible d'accepter l'appel.");
        setConnecting(false);
      }
    }
  }, [callId, canContinue, connectToLiveKit]);

  // ✅ Refuser l'appel (destinataire uniquement)
  const declineCall = useCallback(async () => {
    if (!callId || !canContinue()) return;
    isLeavingRef.current = true;
    try {
      await updateCallStatus(callId, 'declined');
      await disconnectCall();
      exitScreen();
    } catch (e) {
      if (mountedRef.current) {
        setError(e instanceof Error ? e.message : "Impossible de refuser l'appel.");
      }
    }
  }, [callId, canContinue, disconnectCall, exitScreen]);

  const toggleMute = useCallback(async () => {
    if (!connected || ending || !canContinue()) return;
    const nextMuted = !muted;
    try {
      await room.localParticipant.setMicrophoneEnabled(!nextMuted);
      if (canContinue()) setMuted(nextMuted);
    } catch {
      if (canContinue()) setError('Impossible de modifier le microphone.');
    }
  }, [connected, ending, muted, room, canContinue]);

  const endCall = useCallback(async () => {
    if (!callId || ending || !canContinue()) return;
    setEnding(true);
    isLeavingRef.current = true;
    try {
      await updateCallStatus(callId, connected ? 'ended' : 'cancelled');
      await disconnectCall();
      exitScreen();
    } catch (e) {
      if (mountedRef.current) {
        isLeavingRef.current = false;
        setError(e instanceof Error ? e.message : "Impossible de terminer l'appel.");
      }
    } finally {
      if (mountedRef.current) setEnding(false);
    }
  }, [callId, ending, connected, canContinue, disconnectCall, exitScreen]);

  const formatDuration = (seconds: number) => {
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;
    return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`;
  };

  return (
    <View style={styles.container}>
      <View style={styles.center}>
        <Avatar name={participantName} uri={participantAvatar} size={96} />
        <Text style={styles.title}>{participantName}</Text>

        {connecting ? (
          <>
            <Text style={styles.subtitle}>Connexion à l’appel…</Text>
            <ActivityIndicator color={colors.accent} size="large" />
          </>
        ) : error ? (
          <Text style={styles.error}>{error}</Text>
        ) : isAccepted ? (
          <Text style={styles.subtitle}>
            Appel connecté • {formatDuration(callDuration)}
          </Text>
        ) : isCaller ? (
          <Text style={styles.subtitle}>Sonnerie…</Text>
        ) : (
          <Text style={styles.subtitle}>Appel entrant…</Text>
        )}

        <View style={styles.actions}>
          {/* ✅ Si destinataire et appel pas encore accepté : Refuser + Accepter */}
          {!isCaller && callStatus === 'ringing' && !isAccepted && (
            <>
              <Pressable style={styles.declineButton} onPress={declineCall}>
                <Ionicons name="close" size={30} color="#FFFFFF" />
              </Pressable>
              <Pressable style={styles.acceptButton} onPress={acceptCall}>
                <Ionicons name="call" size={30} color="#081426" />
              </Pressable>
            </>
          )}

          {/* ✅ Si appelant OU appel accepté : Micro + Raccrocher (visible pour les deux) */}
          {(isCaller || isAccepted) && (
            <>
              <Pressable
                style={[
                  styles.controlButton,
                  muted && styles.controlButtonActive,
                  (!connected || ending) && styles.disabledButton,
                ]}
                onPress={toggleMute}
                disabled={!connected || ending}
              >
                <Ionicons name={muted ? 'mic-off' : 'mic'} size={26} color="#FFFFFF" />
              </Pressable>

              <Pressable style={styles.endButton} onPress={endCall} disabled={ending}>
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
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18, paddingHorizontal: 30 },
  title: { color: '#FFFFFF', fontSize: 24, fontWeight: '700' },
  subtitle: { color: '#A8B6C8', fontSize: 16, textAlign: 'center' },
  error: { color: '#FF8A32', fontSize: 14, textAlign: 'center' },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 24, marginTop: 40 },
  controlButton: { width: 60, height: 60, borderRadius: 30, backgroundColor: '#1E3A5F', alignItems: 'center', justifyContent: 'center' },
  controlButtonActive: { backgroundColor: '#EF4444' },
  disabledButton: { opacity: 0.45 },
  endButton: { width: 72, height: 72, borderRadius: 36, backgroundColor: '#EF4444', alignItems: 'center', justifyContent: 'center' },
  declineButton: { width: 72, height: 72, borderRadius: 36, backgroundColor: '#EF4444', alignItems: 'center', justifyContent: 'center' },
  acceptButton: { width: 72, height: 72, borderRadius: 36, backgroundColor: '#4ADE80', alignItems: 'center', justifyContent: 'center' },
});




