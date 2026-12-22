import GroupCallScreen from '@/features/calls/components/GroupCallScreen';
import { GROUP_CALLS_ENABLED } from '@/features/calls/config';
import CallerWaitingUI from '@/features/calls/components/CallerWaitingUI';
import IncomingCallUI from '@/features/calls/components/IncomingCallUI';
import OngoingCallUI from '@/features/calls/components/OngoingCallUI';
import VideoCallUI from '@/features/calls/components/VideoCallUI';
import { useCallRingtone } from '@/features/calls/hooks/useCallRingtone';
import { useCallStatus } from '@/features/calls/hooks/useCallStatus';
import {
  useLiveKitRoom,
  type UseLiveKitRoomResult,
} from '@/features/calls/hooks/useLiveKitRoom';
import { setActiveCallId } from '@/lib/active-call';
import { dismissFullScreenIncomingCall } from '@/lib/full-screen-call';
import { dismissNotificationsByCallId } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import {
  endCall,
  getCallType,
  getCallWithParticipant,
  updateCallStatus,
  type CallStatus,
} from '@/services/call.service';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ActivityIndicator, View } from 'react-native';

function PrivateCallScreen() {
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
  const [isVideoCall, setIsVideoCall] = useState(false);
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
    isVideoCall,
    connect: false,
    onFatalDisconnect: handleFatalDisconnect,
  });

  const {
    room: livekitRoom,
    connect: livekitConnect,
    disconnect: livekitDisconnect,
    toggleMute: livekitToggleMute,
    toggleSpeaker: livekitToggleSpeaker,
    toggleCamera: livekitToggleCamera,
    switchCamera: livekitSwitchCamera,
    connected: livekitConnected,
    connecting: livekitConnecting,
    reconnecting: livekitReconnecting,
    muted: livekitMuted,
    speakerOn: livekitSpeakerOn,
    cameraEnabled: livekitCameraEnabled,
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
        setIsVideoCall(call.mode === 'video');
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

  // Mémorise l'appel actif pour éviter qu'IncomingCallModal ne s'affiche en
  // doublon quand CallScreen est déjà ouvert pour ce callId.
  useEffect(() => {
    if (callId) {
      setActiveCallId(callId);
    }
    return () => {
      setActiveCallId(null);
    };
  }, [callId]);

  // Supprime la notification full-screen intent native quand l'interface
  // React Native prend le relais (app ouverte par tap sur notification ou
  // retour au premier plan). Cela évite une double sonnerie.
  useEffect(() => {
    dismissFullScreenIncomingCall();
  }, []);

  const acceptCall = useCallback(
    async (camera = true) => {
      if (!callId || acceptingRef.current || leavingRef.current) {
        return;
      }

      acceptingRef.current = true;

      try {
        await updateCallStatus(callId, 'accepted');
        setAcceptedLocally(true);
        dismissFullScreenIncomingCall();
        void dismissNotificationsByCallId(callId);
        await livekitConnect({ camera });
      } catch (e) {
        acceptingRef.current = false;
        if (mountedRef.current) {
          setError(
            e instanceof Error
              ? e.message
              : "Impossible d'accepter l'appel."
          );
        }
      }
    },
    [callId, livekitConnect]
  );

  const declineCall = useCallback(async () => {
    if (!callId || leavingRef.current) {
      return;
    }

    if (hasAcceptedEffective || livekitConnected) {
      return;
    }

    leavingRef.current = true;
    ringtone.stop();
    dismissFullScreenIncomingCall();
    void dismissNotificationsByCallId(callId);

    try {
      await endCall(callId, 'declined', 'declined');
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
      return;
    }

    setEnding(true);
    leavingRef.current = true;
    ringtone.stop();
    dismissFullScreenIncomingCall();
    void dismissNotificationsByCallId(callId);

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

    try {
      await endCall(callId, status, reason);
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
    if (livekitConnecting || loading) {
      return isVideoCall ? "Connexion à l'appel vidéo…" : "Connexion à l'appel…";
    }
    if (error || livekitError) return error || livekitError;
    if (livekitReconnecting) return 'Reconnexion…';
    if (hasAcceptedEffective) {
      const minutes = Math.floor(callDuration / 60);
      const seconds = callDuration % 60;
      const duration = `${minutes}:${seconds.toString().padStart(2, '0')}`;
      return isVideoCall ? `Appel vidéo • ${duration}` : `Appel en cours • ${duration}`;
    }
    if (isCaller) {
      return isVideoCall
        ? 'Appel vidéo en attente de réponse…'
        : 'Appel en attente de réponse…';
    }
    return isVideoCall ? 'Appel vidéo entrant…' : 'Appel entrant…';
  }, [
    livekitConnecting,
    livekitReconnecting,
    livekitError,
    error,
    hasAcceptedEffective,
    callDuration,
    isCaller,
    isVideoCall,
    loading,
  ]);

  const showIncomingControls =
    isCaller === false &&
    callStatus === 'ringing' &&
    !hasAcceptedEffective &&
    !livekitConnecting &&
    !livekitConnected;

  const showCallerWaiting =
    isCaller === true && !hasAcceptedEffective && !livekitConnected;

  const renderOngoingCall = () => {
    if (isVideoCall) {
      return (
        <VideoCallUI
          room={livekitRoom}
          callerName={participantName}
          callerAvatar={participantAvatar}
          statusText={statusText}
          muted={livekitMuted}
          speakerOn={livekitSpeakerOn}
          cameraEnabled={livekitCameraEnabled}
          onToggleMute={livekitToggleMute}
          onToggleSpeaker={livekitToggleSpeaker}
          onToggleCamera={livekitToggleCamera}
          onSwitchCamera={livekitSwitchCamera}
          onEndCall={handleEndCall}
          ending={ending}
          disabled={ending}
        />
      );
    }

    return (
      <OngoingCallUI
        callerName={participantName}
        callerAvatar={participantAvatar}
        statusText={statusText}
        muted={livekitMuted}
        speakerOn={livekitSpeakerOn}
        onToggleMute={livekitToggleMute}
        onToggleSpeaker={livekitToggleSpeaker}
        onEndCall={handleEndCall}
        ending={ending}
        disabled={ending}
      />
    );
  };

  return (
    <View style={{ flex: 1 }}>
      {showIncomingControls ? (
        <IncomingCallUI
          callerName={participantName}
          callerAvatar={participantAvatar}
          subtitle={isVideoCall ? 'Appel vidéo entrant' : 'Appel audio entrant'}
          onAccept={() => acceptCall(true)}
          onAcceptWithCameraOff={isVideoCall ? () => acceptCall(false) : undefined}
          onDecline={declineCall}
          disabled={ending}
        />
      ) : showCallerWaiting ? (
        <CallerWaitingUI
          calleeName={participantName}
          calleeAvatar={participantAvatar}
          statusText={statusText}
          onCancel={handleEndCall}
          disabled={ending}
          loading={ending}
        />
      ) : (
        renderOngoingCall()
      )}
    </View>
  );
}

export default function CallScreen() {
  const { callId, conversationId } = useLocalSearchParams<{
    callId: string;
    conversationId: string;
  }>();

  const [callType, setCallType] = useState<'private' | 'group' | null>(null);
  const [typeLoading, setTypeLoading] = useState(GROUP_CALLS_ENABLED);
  const [typeError, setTypeError] = useState(false);

  useEffect(() => {
    if (!GROUP_CALLS_ENABLED || !callId) {
      return;
    }

    let active = true;

    async function loadType() {
      try {
        const type = await getCallType(callId);
        if (!active) return;
        if (type === 'private' || type === 'group') {
          setCallType(type);
        } else {
          setTypeError(true);
        }
      } catch {
        if (active) setTypeError(true);
      } finally {
        if (active) setTypeLoading(false);
      }
    }

    void loadType();

    return () => {
      active = false;
    };
  }, [callId]);

  if (!GROUP_CALLS_ENABLED || typeError) {
    return <PrivateCallScreen />;
  }

  if (typeLoading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator />
      </View>
    );
  }

  if (callType === 'group' && conversationId) {
    return <GroupCallScreen callId={callId} conversationId={conversationId} />;
  }

  return <PrivateCallScreen />;
}
