import Avatar from '@/components/ui/Avatar';
import type { Call } from '@/services/call.service';
import {
  getCallWithParticipant,
  updateCallStatus,
} from '@/services/call.service';
import { colors } from '@/theme/tokens';
import { Ionicons } from '@expo/vector-icons';
import { Audio } from 'expo-av'; // Import pour la sonnerie
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

type Props = {
  call: Call | null;
  onClose: () => void;
};

export default function IncomingCallModal({
  call,
  onClose,
}: Props) {
  const router = useRouter();
  const [handling, setHandling] = useState(false);
  const [error, setError] = useState('');
  const [callerName, setCallerName] = useState('Appel entrant');
  const [callerAvatar, setCallerAvatar] = useState<string | null>(null);

  // 1. Récupérer les infos de l'appelant
  useEffect(() => {
    if (!call) return;

    let active = true;

    void getCallWithParticipant(call.id)
      .then(({ participant }) => {
        if (!active) return;
        setCallerName(participant.fullName || 'Appel entrant');
        setCallerAvatar(participant.avatarUrl);
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [call]);

  // 2. Gérer la sonnerie en boucle
  useEffect(() => {
    if (!call) return;

    let sound: Audio.Sound | null = null;
    let isMounted = true;

    async function playRingtone() {
      try {
        // Charge le son (assure-toi d'avoir un fichier ringtone.mp3 dans tes assets)
        const { sound: newSound } = await Audio.Sound.createAsync(
          require('../../../../assets/sounds/ringtone.mp3'), 
          { shouldPlay: true, isLooping: true }
        );
        
        if (isMounted) {
          sound = newSound;
        } else {
          await newSound.unloadAsync();
        }
      } catch (e) {
        console.log('Erreur lecture sonnerie:', e);
      }
    }

    void playRingtone();

    // Nettoyage quand le modal se ferme
    return () => {
      isMounted = false;
      if (sound) {
        void sound.unloadAsync();
      }
    };
  }, [call]);

  if (!call) return null;

  async function accept() {
    if (!call || handling) return;

    try {
      setHandling(true);

      const { call: currentCall } = await getCallWithParticipant(call.id);

      if (currentCall.status !== 'ringing') {
        setError('Cet appel n’est plus disponible.');
        onClose();
        return;
      }

      await updateCallStatus(call.id, 'accepted');

      onClose();

      router.push({
        pathname: '/call/[callId]',
        params: {
          callId: call.id,
          conversationId: call.conversation_id,
        },
      });
    } catch (e) {
      const message =
        e instanceof Error ? e.message : "Impossible d'accepter l'appel.";
      setError(message);
    } finally {
      setHandling(false);
    }
  }

  async function decline() {
    if (!call || handling) return;

    try {
      setHandling(true);

      await updateCallStatus(call.id, 'declined');

      onClose();
    } catch (e) {
      const message =
        e instanceof Error ? e.message : 'Impossible de refuser l’appel.';
      setError(message);
    } finally {
      setHandling(false);
    }
  }

  return (
    <Modal transparent visible animationType="fade">
      <View style={styles.overlay}>
        <View style={styles.card}>
          <Avatar name={callerName} uri={callerAvatar} size={88} />

          <Text style={styles.title}>{callerName}</Text>
          <Text style={styles.subtitle}>Appel audio entrant…</Text>

          {error ? <Text style={styles.error}>{error}</Text> : null}

          <View style={styles.actions}>
            <Pressable
              style={[styles.button, styles.declineButton]}
              onPress={decline}
              disabled={handling}
              accessibilityLabel="Refuser l'appel"
            >
              {handling ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Ionicons name="close" size={28} color="#FFFFFF" />
              )}
            </Pressable>

            <Pressable
              style={[styles.button, styles.acceptButton]}
              onPress={accept}
              disabled={handling}
              accessibilityLabel="Accepter l'appel"
            >
              {handling ? (
                <ActivityIndicator color="#081426" />
              ) : (
                <Ionicons name="call" size={28} color="#081426" />
              )}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: colors.background,
    borderRadius: 24,
    padding: 28,
    alignItems: 'center',
    gap: 12,
  },
  title: {
    color: colors.text,
    fontSize: 24,
    fontWeight: '700',
  },
  subtitle: {
    color: colors.textSecondary,
    fontSize: 15,
  },
  error: {
    color: '#EF4444',
    textAlign: 'center',
  },
  actions: {
    flexDirection: 'row',
    gap: 28,
    marginTop: 24,
  },
  button: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  declineButton: {
    backgroundColor: '#EF4444',
  },
  acceptButton: {
    backgroundColor: colors.accent,
  },
});




