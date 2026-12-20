import CallPresentation from '@/features/calls/components/CallPresentation';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

type Props = {
  callerName: string;
  callerAvatar: string | null;
  subtitle?: string;
  onAccept: () => void;
  onAcceptWithCameraOff?: () => void;
  onDecline: () => void;
  disabled?: boolean;
  loading?: boolean;
  error?: string;
};

export default function IncomingCallUI({
  callerName,
  callerAvatar,
  subtitle = 'Appel audio entrant',
  onAccept,
  onAcceptWithCameraOff,
  onDecline,
  disabled = false,
  loading = false,
  error,
}: Props) {
  return (
    <CallPresentation
      name={callerName}
      avatar={callerAvatar}
      subtitle={subtitle}
      animatedSubtitle
      error={error}
      testID="incoming-call-ui"
      actions={
        <View style={styles.actionsWrapper}>
          <View style={styles.mainActions}>
            <View style={styles.actionColumn}>
              <Pressable
                style={styles.declineButton}
                onPress={onDecline}
                disabled={disabled}
                accessibilityLabel="Refuser l'appel"
                accessibilityRole="button"
                testID="decline-button"
              >
                {loading ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Ionicons
                    name="call"
                    size={34}
                    color="#FFFFFF"
                    style={styles.declineIcon}
                  />
                )}
              </Pressable>
              <Text style={styles.actionLabel}>Refuser</Text>
            </View>

            <View style={styles.actionColumn}>
              <Pressable
                style={styles.acceptButton}
                onPress={onAccept}
                disabled={disabled}
                accessibilityLabel="Accepter l'appel"
                accessibilityRole="button"
                testID="accept-button"
              >
                {loading ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Ionicons name="call" size={34} color="#FFFFFF" />
                )}
              </Pressable>
              <Text style={styles.actionLabel}>Accepter</Text>
            </View>
          </View>

          {onAcceptWithCameraOff ? (
            <Pressable
              onPress={onAcceptWithCameraOff}
              disabled={disabled}
              accessibilityLabel="Accepter avec la caméra éteinte"
              accessibilityRole="button"
              testID="accept-without-camera-button"
            >
              <Text style={styles.cameraOffText}>
                Accepter sans caméra
              </Text>
            </Pressable>
          ) : null}
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({
  actionsWrapper: {
    alignItems: 'center',
    width: '100%',
    gap: 20,
  },
  mainActions: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-evenly',
    width: '100%',
  },
  actionColumn: {
    alignItems: 'center',
    gap: 14,
  },
  cameraOffText: {
    color: '#A8B6C8',
    fontSize: 15,
    fontWeight: '500',
    textDecorationLine: 'underline',
  },
  declineButton: {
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
  declineIcon: {
    transform: [{ rotate: '135deg' }],
  },
  acceptButton: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: '#22C55E',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#22C55E',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.35,
    shadowRadius: 16,
    elevation: 12,
  },
  actionLabel: {
    color: '#A8B6C8',
    fontSize: 15,
    fontWeight: '500',
  },
});
