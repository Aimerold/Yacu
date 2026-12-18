import CallPresentation from '@/features/calls/components/CallPresentation';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

type Props = {
  calleeName: string;
  calleeAvatar: string | null;
  statusText: string;
  onCancel: () => void;
  disabled?: boolean;
  loading?: boolean;
};

export default function CallerWaitingUI({
  calleeName,
  calleeAvatar,
  statusText,
  onCancel,
  disabled = false,
  loading = false,
}: Props) {
  return (
    <CallPresentation
      name={calleeName}
      avatar={calleeAvatar}
      subtitle={statusText}
      animatedSubtitle
      testID="caller-waiting-ui"
      actions={
        <View style={styles.actionColumn}>
          <Pressable
            style={styles.cancelButton}
            onPress={onCancel}
            disabled={disabled}
            accessibilityLabel="Annuler l'appel"
            accessibilityRole="button"
            testID="cancel-button"
          >
            {loading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Ionicons name="call" size={34} color="#FFFFFF" style={styles.cancelIcon} />
            )}
          </Pressable>
          <Text style={styles.actionLabel}>Annuler</Text>
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({
  actionColumn: {
    alignItems: 'center',
    gap: 14,
  },
  cancelButton: {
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
  cancelIcon: {
    transform: [{ rotate: '135deg' }],
  },
  actionLabel: {
    color: '#A8B6C8',
    fontSize: 15,
    fontWeight: '500',
  },
});
