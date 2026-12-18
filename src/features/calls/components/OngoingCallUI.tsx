import CallPresentation from '@/features/calls/components/CallPresentation';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

type Props = {
  callerName: string;
  callerAvatar: string | null;
  statusText: string;
  muted: boolean;
  speakerOn: boolean;
  onToggleMute: () => void;
  onToggleSpeaker: () => void;
  onEndCall: () => void;
  ending?: boolean;
  disabled?: boolean;
};

export default function OngoingCallUI({
  callerName,
  callerAvatar,
  statusText,
  muted,
  speakerOn,
  onToggleMute,
  onToggleSpeaker,
  onEndCall,
  ending = false,
  disabled = false,
}: Props) {
  // Extraire la durée du statusText si elle est au format "Appel en cours • mm:ss".
  const durationMatch = statusText.match(/(\d+:\d{2})$/);
  const duration = durationMatch ? durationMatch[1] : null;
  const label = duration ? 'Appel en cours' : statusText;

  return (
    <CallPresentation
      name={callerName}
      avatar={callerAvatar}
      subtitle={label}
      duration={duration}
      testID="ongoing-call-ui"
      actions={
        <>
          <View style={styles.actionColumn}>
            <Pressable
              style={[
                styles.controlButton,
                muted && styles.controlButtonActive,
                (!speakerOn && !muted) && styles.controlButtonInactive,
              ]}
              onPress={onToggleMute}
              disabled={disabled}
              accessibilityLabel="Microphone"
              accessibilityRole="button"
              testID="mute-button"
            >
              <Ionicons
                name={muted ? 'mic-off' : 'mic'}
                size={26}
                color="#FFFFFF"
              />
            </Pressable>
            <Text style={styles.actionLabel}>{muted ? 'Couper' : 'Micro'}</Text>
          </View>

          <View style={styles.actionColumn}>
            <Pressable
              style={[
                styles.controlButton,
                speakerOn && styles.controlButtonActive,
                (!speakerOn && !muted) && styles.controlButtonInactive,
              ]}
              onPress={onToggleSpeaker}
              disabled={disabled}
              accessibilityLabel="Haut-parleur"
              accessibilityRole="button"
              testID="speaker-button"
            >
              <Ionicons
                name={speakerOn ? 'volume-high' : 'volume-medium'}
                size={26}
                color="#FFFFFF"
              />
            </Pressable>
            <Text style={styles.actionLabel}>{speakerOn ? 'Haut-parleur' : 'Écouteur'}</Text>
          </View>

          <View style={styles.actionColumn}>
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
                <Ionicons name="call" size={30} color="#FFFFFF" style={styles.endIcon} />
              )}
            </Pressable>
            <Text style={[styles.actionLabel, styles.endLabel]}>Raccrocher</Text>
          </View>
        </>
      }
    />
  );
}

const styles = StyleSheet.create({
  actionColumn: {
    alignItems: 'center',
    gap: 14,
  },
  controlButton: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#1E3A5F',
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlButtonActive: {
    backgroundColor: '#EF4444',
  },
  controlButtonInactive: {
    backgroundColor: '#1E3A5F',
  },
  endButton: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#EF4444',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.35,
    shadowRadius: 16,
    elevation: 12,
  },
  endIcon: {
    transform: [{ rotate: '135deg' }],
  },
  actionLabel: {
    color: '#A8B6C8',
    fontSize: 14,
    fontWeight: '500',
  },
  endLabel: {
    color: '#EF4444',
  },
});
