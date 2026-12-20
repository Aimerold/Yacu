import Avatar from '@/components/ui/Avatar';
import { colors } from '@/theme/tokens';
import { Ionicons } from '@expo/vector-icons';
import { VideoView } from '@livekit/react-native';
import {
  LocalVideoTrack,
  Participant,
  RemoteVideoTrack,
  Room,
  Track,
  type VideoTrack,
} from 'livekit-client';
import {
  ActivityIndicator,
  Dimensions,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type Props = {
  room: Room;
  callerName: string;
  callerAvatar: string | null;
  statusText: string;
  muted: boolean;
  speakerOn: boolean;
  cameraEnabled: boolean;
  onToggleMute: () => void;
  onToggleSpeaker: () => void;
  onToggleCamera: () => void;
  onSwitchCamera: () => void;
  onEndCall: () => void;
  ending?: boolean;
  disabled?: boolean;
};

const { width: screenWidth } = Dimensions.get('window');
const PIP_WIDTH = Math.min(screenWidth * 0.32, 140);
const PIP_HEIGHT = (PIP_WIDTH * 4) / 3;

function getRemoteVideoTrack(room: Room): RemoteVideoTrack | undefined {
  const participants = room.remoteParticipants;
  if (!participants) return undefined;
  for (const participant of participants.values()) {
    const publication = participant.getTrackPublication?.(Track.Source.Camera);
    if (publication?.track instanceof RemoteVideoTrack) {
      return publication.track;
    }
  }
  return undefined;
}

function getLocalVideoTrack(room: Room): VideoTrack | undefined {
  const publication = room.localParticipant?.getTrackPublication?.(
    Track.Source.Camera
  );
  const track = publication?.track;
  if (track instanceof LocalVideoTrack || track instanceof RemoteVideoTrack) {
    return track as VideoTrack;
  }
  return undefined;
}

function getRemoteParticipant(room: Room): Participant | undefined {
  const participants = room.remoteParticipants;
  if (!participants) return undefined;
  return participants.values().next().value;
}

export default function VideoCallUI({
  room,
  callerName,
  callerAvatar,
  statusText,
  muted,
  speakerOn,
  cameraEnabled,
  onToggleMute,
  onToggleSpeaker,
  onToggleCamera,
  onSwitchCamera,
  onEndCall,
  ending = false,
  disabled = false,
}: Props) {
  const insets = useSafeAreaInsets();
  const remoteVideo = getRemoteVideoTrack(room);
  const localVideo = getLocalVideoTrack(room);
  const remoteParticipant = getRemoteParticipant(room);
  const remoteIdentity = remoteParticipant?.identity;
  const hasRemoteVideo = !!remoteVideo;

  return (
    <View style={styles.root}>
      {/* Vidéo distante en plein écran ou avatar de fallback. */}
      <View style={styles.remoteContainer}>
        {hasRemoteVideo ? (
          <VideoView
            style={StyleSheet.absoluteFill}
            videoTrack={remoteVideo}
            objectFit="cover"
            zOrder={0}
          />
        ) : (
          <View style={styles.remoteFallback}>
            <Avatar name={callerName} uri={callerAvatar} size={120} />
            <Text style={styles.remoteName}>{callerName}</Text>
          </View>
        )}
      </View>

      {/* Aperçu vidéo local en Picture-in-Picture. */}
      <View
        style={[
          styles.pipContainer,
          {
            top: insets.top + 16,
            right: 16,
            width: PIP_WIDTH,
            height: PIP_HEIGHT,
          },
        ]}
      >
        {cameraEnabled && localVideo ? (
          <VideoView
            style={styles.pipVideo}
            videoTrack={localVideo}
            objectFit="cover"
            mirror
            zOrder={1}
          />
        ) : (
          <View style={styles.pipFallback}>
            <Ionicons name="videocam-off" size={28} color="#A8B6C8" />
          </View>
        )}
      </View>

      {/* Indicateur d'état en haut. */}
      <View
        style={[
          styles.statusBar,
          { top: insets.top + 16, left: 16, right: PIP_WIDTH + 32 },
        ]}
      >
        <Text style={styles.statusText} numberOfLines={1}>
          {statusText}
        </Text>
        {remoteIdentity ? null : (
          <Text style={styles.statusSubtext}>En attente du correspondant…</Text>
        )}
      </View>

      {/* Contrôles en bas. */}
      <View
        style={[
          styles.controls,
          { paddingBottom: Math.max(insets.bottom, 24) + 12 },
        ]}
      >
        <View style={styles.controlRow}>
          <ControlButton
            active={muted}
            activeColor="#EF4444"
            icon={muted ? 'mic-off' : 'mic'}
            label={muted ? 'Couper' : 'Micro'}
            onPress={onToggleMute}
            disabled={disabled}
            testID="mute-button"
          />
          <ControlButton
            active={cameraEnabled}
            activeColor="#22C55E"
            icon={cameraEnabled ? 'videocam' : 'videocam-off'}
            label={cameraEnabled ? 'Caméra' : 'Caméra off'}
            onPress={onToggleCamera}
            disabled={disabled}
            testID="camera-button"
          />
          <ControlButton
            active={speakerOn}
            activeColor="#3B82F6"
            icon={speakerOn ? 'volume-high' : 'volume-medium'}
            label={speakerOn ? 'Haut-parleur' : 'Écouteur'}
            onPress={onToggleSpeaker}
            disabled={disabled}
            testID="speaker-button"
          />
          <ControlButton
            active={false}
            activeColor="#1E3A5F"
            icon="camera-reverse"
            label="Retourner"
            onPress={onSwitchCamera}
            disabled={disabled || !cameraEnabled}
            testID="switch-camera-button"
          />
        </View>

        <Pressable
          style={styles.endButton}
          onPress={onEndCall}
          disabled={disabled || ending}
          accessibilityLabel="Raccrocher"
          accessibilityRole="button"
          testID="end-button"
        >
          {ending ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Ionicons
              name="call"
              size={30}
              color="#FFFFFF"
              style={styles.endIcon}
            />
          )}
        </Pressable>
        <Text style={styles.endLabel}>Raccrocher</Text>
      </View>
    </View>
  );
}

type ControlButtonProps = {
  active: boolean;
  activeColor: string;
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
};

function ControlButton({
  active,
  activeColor,
  icon,
  label,
  onPress,
  disabled,
  testID,
}: ControlButtonProps) {
  return (
    <View style={styles.actionColumn}>
      <Pressable
        style={[
          styles.controlButton,
          active && { backgroundColor: activeColor },
        ]}
        onPress={onPress}
        disabled={disabled}
        accessibilityLabel={label}
        accessibilityRole="button"
        testID={testID}
      >
        <Ionicons name={icon} size={24} color="#FFFFFF" />
      </Pressable>
      <Text style={styles.actionLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000000',
  },
  remoteContainer: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.background,
    zIndex: 0,
  },
  remoteFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 20,
  },
  remoteName: {
    color: colors.text,
    fontSize: 24,
    fontWeight: '600',
  },
  pipContainer: {
    position: 'absolute',
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#1E293B',
    zIndex: 2,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },
  pipVideo: {
    flex: 1,
    borderRadius: 12,
  },
  pipFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusBar: {
    position: 'absolute',
    zIndex: 3,
    alignItems: 'flex-start',
  },
  statusText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  statusSubtext: {
    color: '#CBD5E1',
    fontSize: 13,
    marginTop: 4,
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  controls: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 4,
    alignItems: 'center',
    paddingTop: 24,
    paddingHorizontal: 20,
  },
  controlRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-evenly',
    width: '100%',
    marginBottom: 24,
  },
  actionColumn: {
    alignItems: 'center',
    gap: 8,
    minWidth: 64,
  },
  controlButton: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(30, 58, 95, 0.9)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionLabel: {
    color: '#CBD5E1',
    fontSize: 12,
    fontWeight: '500',
  },
  endButton: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#EF4444',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.35,
    shadowRadius: 16,
    elevation: 12,
    marginBottom: 8,
  },
  endIcon: {
    transform: [{ rotate: '135deg' }],
  },
  endLabel: {
    color: '#EF4444',
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 8,
  },
});
