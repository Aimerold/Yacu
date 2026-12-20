import OngoingCallUI from '@/features/calls/components/OngoingCallUI';
import VideoCallUI from '@/features/calls/components/VideoCallUI';
import { useCallStatus } from '@/features/calls/hooks/useCallStatus';
import {
  useLiveKitRoom,
  type UseLiveKitRoomResult,
} from '@/features/calls/hooks/useLiveKitRoom';
import { dismissNotificationsByCallId } from '@/lib/notifications';
import { dismissFullScreenIncomingCall } from '@/lib/full-screen-call';
import type { Call } from '@/services/call.service';
import {
  endCall,
  getCallWithParticipant,
  updateCallStatus,
} from '@/services/call.service';
import { useAudioPlayer } from 'expo-audio';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';

import IncomingCallUI from './IncomingCallUI';

type Props = {
  call: Call | null;
  onClose: () => void;
};

export default function IncomingCallModal({ call, onClose }: Props) {
  const [handling, setHandling] = useState(false);
  const [error, setError] = useState('');
  const [callerName, setCallerName] = useState('Appel entrant');
  const [callerAvatar, setCallerAvatar] = useState<string | null>(null);
  const [isVideoCall, setIsVideoCall] = useState(false);
  const [acceptedLocally, setAcceptedLocally] = useState(false);
  const [callDuration, setCallDuration] = useState(0);
  const handledRef = useRef(false);
  const leavingRef = useRef(false);

  const conversationId = call?.conversation_id;

  // Sonnerie locale du modal (remplacée par useCallRingtone dans CallScreen).
  const player = useAudioPlayer(
    require('../../../../assets/sounds/ringtone.mp3')
  );
  const playerRef = useRef(player);
  useEffect(() => {
    playerRef.current = player;
  });

  // Réinitialise les flags d'action et la sonnerie quand l'identifiant d'appel
  // change. L'état React est remis à zéro par React lui-même grâce à la clé
  // `key={call?.id}` utilisée par le parent.
  useEffect(() => {
    handledRef.current = false;
    leavingRef.current = false;
    try {
      playerRef.current.pause();
    } catch {
      // Ignorer les erreurs de pause.
    }
  }, [call?.id]);

  useEffect(() => {
    if (!call) return;
    let active = true;
    void getCallWithParticipant(call.id)
      .then(({ call: currentCall, participant }) => {
        if (!active) return;
        setCallerName(participant.fullName || 'Appel entrant');
        setCallerAvatar(participant.avatarUrl);
        setIsVideoCall(currentCall.mode === 'video');
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [call]);

  useEffect(() => {
    if (!call) return;
    try {
      // eslint-disable-next-line react-hooks/immutability
      player.loop = true;
      player.play();
    } catch {
      // Ignorer silencieusement : la sonnerie n'est pas critique.
    }
    return () => {
      player.pause();
    };
  }, [call, player]);

  const handleFatalDisconnect = useCallback(
    async (message: string) => {
      if (leavingRef.current || !call) return;
      leavingRef.current = true;
      try {
        await endCall(call.id, 'failed', 'network');
      } catch {
        // Ignorer : l'objectif est de fermer le modal proprement.
      }
      setError(message);
      onClose();
    },
    [call, onClose]
  );

  const livekit = useLiveKitRoom({
    callId: call?.id,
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

  const livekitRef = useRef<UseLiveKitRoomResult>(livekit);
  const ringtoneRef = useRef<{ stop: () => void }>({ stop: () => {} });

  useEffect(() => {
    livekitRef.current = livekit;
    ringtoneRef.current = { stop: () => player.pause() };
  });

  const handleTerminalStatus = useCallback(
    (status: string) => {
      if (leavingRef.current) return;
      leavingRef.current = true;
      ringtoneRef.current.stop();
      livekitRef.current.disconnect().finally(() => {
        void dismissNotificationsByCallId(call?.id ?? '');
        dismissFullScreenIncomingCall();
        onClose();
      });
    },
    [call, onClose]
  );

  const handleAccepted = useCallback(() => {
    void livekitRef.current.connect();
  }, []);

  const { hasAccepted } = useCallStatus({
    callId: call?.id,
    isCaller: false,
    initialStatus: call?.status ?? null,
    onTerminal: handleTerminalStatus,
    onAccepted: handleAccepted,
  });

  const hasAcceptedEffective = hasAccepted || acceptedLocally;

  // Arrête la sonnerie dès que l'appel est accepté ou terminal.
  useEffect(() => {
    if (hasAcceptedEffective || !call) {
      player.pause();
    }
  }, [hasAcceptedEffective, call, player]);

  // Chrono dès que l'appel est accepté effectivement.
  useEffect(() => {
    if (!hasAcceptedEffective) return;
    const timer = setInterval(() => {
      setCallDuration((value) => value + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [hasAcceptedEffective]);

  async function accept(camera = true) {
    if (!call || handling || handledRef.current) {
      return;
    }
    handledRef.current = true;
    try {
      setHandling(true);
      const { call: currentCall } = await getCallWithParticipant(call.id);
      if (currentCall.status !== 'ringing') {
        setError('Cet appel n’est plus disponible.');
        onClose();
        return;
      }
      await updateCallStatus(call.id, 'accepted');
      setAcceptedLocally(true);
      dismissFullScreenIncomingCall();
      void dismissNotificationsByCallId(call.id);
      await livekitConnect({ camera });
    } catch (e) {
      handledRef.current = false;
      const message = e instanceof Error ? e.message : "Impossible d'accepter l'appel.";
      if (__DEV__) {
        console.error('[incoming-call] accept failed:', call.id, e);
      }
      setError(message);
    } finally {
      setHandling(false);
    }
  }

  async function acceptWithoutCamera() {
    await accept(false);
  }

  async function decline() {
    if (!call || handling || handledRef.current || leavingRef.current) {
      return;
    }
    handledRef.current = true;
    leavingRef.current = true;
    try {
      setHandling(true);
      const { call: currentCall } = await getCallWithParticipant(call.id);
      if (currentCall.status !== 'ringing') {
        onClose();
        return;
      }
      await endCall(call.id, 'declined', 'declined');
      player.pause();
      void dismissNotificationsByCallId(call.id);
      dismissFullScreenIncomingCall();
      await livekitDisconnect();
      onClose();
    } catch (e) {
      handledRef.current = false;
      leavingRef.current = false;
      const message = e instanceof Error ? e.message : 'Impossible de refuser l’appel.';
      if (__DEV__) {
         
        console.error('[incoming-call] decline failed:', call.id, e);
      }
      setError(message);
    } finally {
      setHandling(false);
    }
  }

  async function handleEndCall() {
    if (!call || handling || leavingRef.current) {
      return;
    }
    leavingRef.current = true;
    try {
      setHandling(true);
      player.pause();
      const status = hasAcceptedEffective || livekitConnected ? 'ended' : 'declined';
      const reason: 'hangup' | 'declined' =
        hasAcceptedEffective || livekitConnected ? 'hangup' : 'declined';
      await endCall(call.id, status, reason);
      void dismissNotificationsByCallId(call.id);
      dismissFullScreenIncomingCall();
      await livekitDisconnect();
      onClose();
    } catch (e) {
      leavingRef.current = false;
      const message = e instanceof Error ? e.message : "Impossible de raccrocher l'appel.";
      if (__DEV__) {
         
        console.error('[incoming-call] handleEndCall failed:', call.id, e);
      }
      setError(message);
    } finally {
      setHandling(false);
    }
  }

  const statusText = useMemo(() => {
    if (livekitConnecting) {
      return isVideoCall ? "Connexion à l'appel vidéo…" : "Connexion à l'appel…";
    }
    if (livekitReconnecting) return 'Reconnexion…';
    if (error || livekitError) return error || livekitError;
    if (hasAcceptedEffective) {
      const duration = `${Math.floor(callDuration / 60)}:${(callDuration % 60)
        .toString()
        .padStart(2, '0')}`;
      return isVideoCall ? `Appel vidéo • ${duration}` : `Appel en cours • ${duration}`;
    }
    return isVideoCall ? 'Appel vidéo entrant' : 'Appel audio entrant';
  }, [
    livekitConnecting,
    livekitReconnecting,
    error,
    livekitError,
    hasAcceptedEffective,
    callDuration,
    isVideoCall,
  ]);

  if (!call) return null;

  const renderAcceptedCall = () => {
    if (isVideoCall) {
      return (
        <VideoCallUI
          room={livekitRoom}
          callerName={callerName}
          callerAvatar={callerAvatar}
          statusText={statusText}
          muted={livekitMuted}
          speakerOn={livekitSpeakerOn}
          cameraEnabled={livekitCameraEnabled}
          onToggleMute={livekitToggleMute}
          onToggleSpeaker={livekitToggleSpeaker}
          onToggleCamera={livekitToggleCamera}
          onSwitchCamera={livekitSwitchCamera}
          onEndCall={handleEndCall}
          ending={handling}
          disabled={handling}
        />
      );
    }

    return (
      <OngoingCallUI
        callerName={callerName}
        callerAvatar={callerAvatar}
        statusText={statusText}
        muted={livekitMuted}
        speakerOn={livekitSpeakerOn}
        onToggleMute={livekitToggleMute}
        onToggleSpeaker={livekitToggleSpeaker}
        onEndCall={handleEndCall}
        ending={handling}
        disabled={handling}
      />
    );
  };

  return (
    <Modal transparent visible animationType="fade" statusBarTranslucent>
      <View style={styles.container}>
        {hasAcceptedEffective ? (
          renderAcceptedCall()
        ) : (
          <IncomingCallUI
            callerName={callerName}
            callerAvatar={callerAvatar}
            subtitle={isVideoCall ? 'Appel vidéo entrant' : 'Appel audio entrant'}
            onAccept={() => accept(true)}
            onAcceptWithCameraOff={isVideoCall ? acceptWithoutCamera : undefined}
            onDecline={decline}
            disabled={handling}
            loading={handling}
            error={error || livekitError}
          />
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
