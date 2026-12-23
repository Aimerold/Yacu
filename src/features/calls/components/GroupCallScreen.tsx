import IncomingCallUI from '@/features/calls/components/IncomingCallUI';
import GroupCallUI from '@/features/calls/components/GroupCallUI';
import { useCallStatus } from '@/features/calls/hooks/useCallStatus';
import { useGroupCallParticipants } from '@/features/calls/hooks/useGroupCallParticipants';
import { useLiveKitRoom } from '@/features/calls/hooks/useLiveKitRoom';
import { setActiveCallId } from '@/lib/active-call';
import { dismissFullScreenIncomingCall } from '@/lib/full-screen-call';
import { dismissNotificationsByCallId } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import {
  acceptGroupCallInvitation,
  declineGroupCallInvitation,
  endGroupCall,
  getCallById,
  joinGroupCall,
  leaveGroupCall,
  type Call,
  type CallParticipantStatus,
} from '@/services/call.service';
import { useRouter } from 'expo-router';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Text,
  View,
} from 'react-native';

type Props = {
  callId: string;
  conversationId: string;
};

const TERMINAL_PARTICIPANT_STATUSES: CallParticipantStatus[] = [
  'left',
  'declined',
  'missed',
];

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export default function GroupCallScreen({ callId, conversationId }: Props) {
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [call, setCall] = useState<Call | null>(null);
  const [myUserId, setMyUserId] = useState<string | null>(null);
  const [groupName, setGroupName] = useState('Groupe');
  const [startedAt, setStartedAt] = useState<string | null>(null);
  const [ending, setEnding] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const mountedRef = useRef(true);
  const hasNavigatedRef = useRef(false);
  const leavingRef = useRef(false);
  const joiningRef = useRef(false);
  const livekitConnectedRef = useRef(false);

  const {
    participants,
    loading: participantsLoading,
    loaded,
    error: participantsError,
    reload: reloadParticipants,
  } = useGroupCallParticipants(callId);

  const participantsLoaded = loaded ?? !participantsLoading;
  const firstLoadParticipantsError =
    !loaded && participantsError ? "Impossible de charger l'appel." : '';
  const displayError = error || firstLoadParticipantsError;

  const me = useMemo(() => {
    if (!myUserId) return undefined;
    return participants.find((p) => p.userId === myUserId);
  }, [participants, myUserId]);

  const myStatus = me?.status ?? null;
  const myRole = me?.role ?? 'participant';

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
      livekitConnectedRef.current = false;
      try {
        await leaveGroupCall(callId);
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
    isVideoCall: false,
    connect: false,
    onFatalDisconnect: handleFatalDisconnect,
  });

  const {
    connect: livekitConnect,
    disconnect: livekitDisconnect,
    toggleMute: livekitToggleMute,
    toggleSpeaker: livekitToggleSpeaker,
    connected: livekitConnected,
    connecting: livekitConnecting,
    reconnecting: livekitReconnecting,
    muted: livekitMuted,
    speakerOn: livekitSpeakerOn,
    error: livekitError,
    room: livekitRoom,
  } = livekit;

  const handleTerminalStatus = useCallback(
    (status: string) => {
      if (leavingRef.current) return;
      leavingRef.current = true;
      livekitConnectedRef.current = false;
      void livekitDisconnect().finally(() => exitScreen());
    },
    [exitScreen, livekitDisconnect]
  );

  const connectAndVerify = useCallback(async () => {
    if (!mountedRef.current || leavingRef.current) return;

    try {
      await livekitConnect();
    } catch {
      // La connexion elle-même a échoué ; on vérifie l’état ci-dessous.
    }

    if (!mountedRef.current || leavingRef.current) return;

    if (livekitRoom.state !== 'connected') {
      leavingRef.current = true;
      livekitConnectedRef.current = false;
      try {
        await leaveGroupCall(callId);
      } catch {
        // Erreur ignorée.
      }
      if (mountedRef.current) {
        setError("Impossible de rejoindre l'appel.");
      }
      exitScreen();
    }
  }, [livekitConnect, livekitRoom, callId, exitScreen]);

  const { callStatus } = useCallStatus({
    callId,
    isCaller: null,
    initialStatus: call?.status ?? null,
    onTerminal: handleTerminalStatus,
    onAccepted: () => undefined,
    isGroup: true,
  });

  // Chargement initial : appel, mon statut et nom du groupe.
  useEffect(() => {
    if (!callId) {
      exitScreen();
      return;
    }

    let active = true;

    async function init() {
      try {
        const [{ data: sessionData }, callData] = await Promise.all([
          supabase.auth.getSession(),
          getCallById(callId),
        ]);

        if (!active || !mountedRef.current) return;

        const userId = sessionData.session?.user.id ?? null;
        if (!userId) {
          setError('Utilisateur non connecté.');
          return;
        }

        if (!callData) {
          setError('Appel introuvable.');
          return;
        }

        setMyUserId(userId);
        setCall(callData);
        setStartedAt(callData.started_at);

        const { data: convData } = await supabase
          .from('conversations')
          .select('name')
          .eq('id', callData.conversation_id)
          .maybeSingle();

        if (active && mountedRef.current && convData) {
          setGroupName(convData.name || 'Groupe');
        }
      } catch (e) {
        if (active && mountedRef.current) {
          setError(
            e instanceof Error ? e.message : 'Impossible de charger l\'appel.'
          );
        }
      } finally {
        if (active && mountedRef.current) setLoading(false);
      }
    }

    void init();

    return () => {
      active = false;
    };
  }, [callId, exitScreen]);

  // Mémorise l'appel actif pour éviter qu'IncomingCallModal ne s'affiche en
  // doublon, et nettoie les notifications natives.
  useEffect(() => {
    setActiveCallId(callId);
    dismissFullScreenIncomingCall();
    void dismissNotificationsByCallId(callId);
    return () => {
      setActiveCallId(null);
    };
  }, [callId]);

  // Rejoint l'appel de groupe une seule fois, puis connecte LiveKit.
  useEffect(() => {
    if (
      !callId ||
      !participantsLoaded ||
      leavingRef.current ||
      joiningRef.current ||
      livekitConnectedRef.current
    ) {
      return;
    }

    if (myStatus === 'accepted') {
      joiningRef.current = true;

      async function doJoin() {
        try {
          await joinGroupCall(callId);
          if (!mountedRef.current || leavingRef.current) return;
          await connectAndVerify();
        } catch (e) {
          joiningRef.current = false;
          if (mountedRef.current) {
            setError(
              e instanceof Error
                ? e.message
                : "Impossible de rejoindre l'appel."
            );
          }
          exitScreen();
        }
      }

      void doJoin();
      return;
    }

    if (myStatus === 'joining' || myStatus === 'joined') {
      joiningRef.current = true;
      void connectAndVerify();
    }
  }, [myStatus, callId, participantsLoaded, connectAndVerify, exitScreen]);

  // Garde une ref à jour de l'état LiveKit pour le cleanup de démontage.
  useEffect(() => {
    if (livekitConnected) {
      livekitConnectedRef.current = true;
    }
  }, [livekitConnected]);

  // Au démontage : si la connexion LiveKit a été établie et qu'on n'a pas
  // déjà quitté explicitement, appelle leaveGroupCall en arrière-plan.
  useEffect(() => {
    return () => {
      if (livekitConnectedRef.current && !leavingRef.current) {
        void leaveGroupCall(callId);
      }
      void livekitDisconnect();
    };
  }, [callId, livekitDisconnect]);

  async function handleAcceptInvitation() {
    if (!callId || leavingRef.current) return;
    try {
      setLoading(true);
      await acceptGroupCallInvitation(callId);
      await reloadParticipants();
    } catch (e) {
      if (mountedRef.current) {
        setError(
          e instanceof Error ? e.message : "Impossible d'accepter l'invitation."
        );
      }
      exitScreen();
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }

  async function handleDeclineInvitation() {
    if (!callId || leavingRef.current) return;
    leavingRef.current = true;
    try {
      await declineGroupCallInvitation(callId);
      await livekitDisconnect();
      exitScreen();
    } catch (e) {
      leavingRef.current = false;
      if (mountedRef.current) {
        setError(
          e instanceof Error ? e.message : "Impossible de refuser l'invitation."
        );
      }
    }
  }

  async function leaveCall(terminateForAll: boolean) {
    if (!callId || leavingRef.current) return;
    leavingRef.current = true;
    setEnding(true);
    livekitConnectedRef.current = false;

    try {
      await livekitDisconnect();
      if (terminateForAll) {
        await endGroupCall(callId, 'hangup');
      } else {
        await leaveGroupCall(callId);
      }
      exitScreen();
    } catch (e) {
      leavingRef.current = false;
      livekitConnectedRef.current = livekitConnected;
      if (mountedRef.current) {
        setError(
          e instanceof Error ? e.message : "Impossible de quitter l'appel."
        );
      }
    } finally {
      if (mountedRef.current) setEnding(false);
    }
  }

  function handleEndCall() {
    if (myRole === 'organizer') {
      Alert.alert(
        'Quitter l\'appel',
        'Que veux-tu faire ?',
        [
          { text: 'Annuler', style: 'cancel' },
          {
            text: 'Quitter l\'appel',
            onPress: () => void leaveCall(false),
          },
          {
            text: 'Terminer pour tous',
            style: 'destructive',
            onPress: () => void leaveCall(true),
          },
        ],
        { cancelable: true }
      );
      return;
    }

    void leaveCall(false);
  }

  const elapsedSeconds = useMemo(() => {
    if (!startedAt) return null;
    const start = Date.parse(startedAt);
    if (Number.isNaN(start)) return null;
    return Math.max(0, Math.floor((now - start) / 1000));
  }, [startedAt, now]);

  const statusText = useMemo(() => {
    if (livekitConnecting || livekitReconnecting) {
      return 'Connexion à l\'appel…';
    }
    if (livekitError || displayError) return livekitError || displayError;
    if (elapsedSeconds !== null) {
      return `Appel audio de groupe • ${formatDuration(elapsedSeconds)}`;
    }
    return 'Appel audio de groupe';
  }, [
    livekitConnecting,
    livekitReconnecting,
    livekitError,
    displayError,
    elapsedSeconds,
  ]);

  // Quand mon statut ou le statut d'appel évolue, relit l'appel pour
  // récupérer l'heure de démarrage réelle.
  useEffect(() => {
    if (!callId || !myUserId || !participantsLoaded) return;

    async function refreshCall() {
      try {
        const refreshed = await getCallById(callId);
        if (mountedRef.current && refreshed?.started_at) {
          setStartedAt(refreshed.started_at);
        }
      } catch {
        // On conserve l'heure déjà connue en cas d'erreur.
      }
    }

    void refreshCall();
  }, [callId, myUserId, participantsLoaded, myStatus, callStatus]);

  // Chrono : rafraîchit l'affichage toutes les secondes quand l'appel a commencé.
  useEffect(() => {
    if (!startedAt) return;
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [startedAt]);

  // Si les participants sont chargés, que mon identité est connue et que je
  // n'en fais pas partie, on affiche un message puis on sort.
  useEffect(() => {
    if (
      !participantsLoaded ||
      !myUserId ||
      myStatus !== null ||
      displayError ||
      leavingRef.current ||
      !mountedRef.current
    ) {
      return;
    }
    setError("Tu ne participes pas à cet appel.");
  }, [participantsLoaded, myUserId, myStatus, displayError]);

  // Sort automatiquement quand l'appel ou mon statut devient terminal.
  const terminalParticipant =
    myStatus !== null && TERMINAL_PARTICIPANT_STATUSES.includes(myStatus);
  const terminalCall =
    callStatus !== null &&
    ['ended', 'failed', 'cancelled', 'busy'].includes(callStatus);

  useEffect(() => {
    if (!terminalParticipant && !terminalCall && !displayError) return;
    if (hasNavigatedRef.current) return;
    const timer = setTimeout(() => exitScreen(), 1500);
    return () => clearTimeout(timer);
  }, [terminalParticipant, terminalCall, displayError, exitScreen]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  if (firstLoadParticipantsError) {
    return (
      <View style={styles.centered}>
        <Text style={styles.message}>{firstLoadParticipantsError}</Text>
      </View>
    );
  }

  if (!displayError && (loading || !participantsLoaded)) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator testID="loading-indicator" />
      </View>
    );
  }

  if (terminalParticipant || terminalCall || displayError) {
    let message = displayError;
    if (!message) {
      if (myStatus === 'declined') {
        message = 'Tu as refusé l\'appel.';
      } else if (myStatus === 'missed') {
        message = 'Appel sans réponse.';
      } else if (myStatus === 'left') {
        message = 'Tu as quitté l\'appel.';
      } else {
        message = 'Cet appel est terminé.';
      }
    }

    return (
      <View style={styles.centered}>
        <Text style={styles.message}>{message}</Text>
      </View>
    );
  }

  if (myStatus === 'invited') {
    return (
      <IncomingCallUI
        callerName={groupName}
        callerAvatar={null}
        subtitle="Appel audio de groupe"
        onAccept={handleAcceptInvitation}
        onDecline={handleDeclineInvitation}
        disabled={loading}
        loading={loading}
      />
    );
  }

  return (
    <GroupCallUI
      groupName={groupName}
      statusText={statusText}
      participants={participants}
      muted={livekitMuted}
      speakerOn={livekitSpeakerOn}
      onToggleMute={livekitToggleMute}
      onToggleSpeaker={livekitToggleSpeaker}
      onEndCall={handleEndCall}
      ending={ending}
      disabled={ending}
    />
  );
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#081426',
  },
  message: {
    color: '#FFFFFF',
    fontSize: 17,
    textAlign: 'center',
    paddingHorizontal: 32,
  },
});
