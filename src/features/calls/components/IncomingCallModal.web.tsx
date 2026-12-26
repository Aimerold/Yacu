import type { Call } from '@/services/call.service';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

type Props = {
  call: Call | null;
  onClose: () => void;
};

/**
 * Variante Web du modal d'appel entrant.
 *
 * Ne charge aucun module natif (LiveKit, WebRTC, full-screen-call…) : les
 * appels audio/vidéo ne sont pas pris en charge sur le navigateur. Un message
 * explicite est affiché à la place d'un écran natif cassé.
 */
export default function IncomingCallModalWeb({ call, onClose }: Props) {
  if (!call) return null;

  return (
    <Modal transparent visible animationType="fade" statusBarTranslucent>
      <View style={styles.container}>
        <View style={styles.card}>
          <Text style={styles.title}>Calls are not supported on the web</Text>
          <Text style={styles.message}>
            Audio and video calls are only available in the Yacu mobile
            application. Please use your phone to make or receive calls.
          </Text>

          <Pressable
            style={styles.button}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
            testID="incoming-call-web-close"
          >
            <Text style={styles.buttonText}>Close</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    backgroundColor: '#0F2138',
    borderRadius: 20,
    padding: 28,
    width: '100%',
    maxWidth: 360,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 138, 50, 0.3)',
  },
  title: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '700',
    textAlign: 'center',
  },
  message: {
    color: '#A8B6C8',
    fontSize: 15,
    textAlign: 'center',
    marginTop: 12,
    lineHeight: 22,
  },
  button: {
    marginTop: 24,
    backgroundColor: '#FF8A32',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 24,
    minWidth: 140,
    alignItems: 'center',
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
  },
});
