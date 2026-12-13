import Avatar from '@/components/ui/Avatar';
import { dismissNotificationsByCallId } from '@/lib/notifications';
import type { Call } from '@/services/call.service';
import {
  endCall,
  getCallWithParticipant,
  updateCallStatus,
} from '@/services/call.service';
import { colors } from '@/theme/tokens';
import { Ionicons } from '@expo/vector-icons';
import { useAudioPlayer } from 'expo-audio';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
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
  const handledRef = useRef(false);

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

  // ✅ Création du player (sans options non supportées)
  const player = useAudioPlayer(
    require('../../../../assets/sounds/ringtone.mp3')
  );

  // ✅ Configuration et lecture dans un useEffect
  useEffect(() => {
    if (!call) return;

    try {
      // On utilise `player.loop = true` mais avec une directive pour le linter
      // eslint-disable-next-line react-hooks/immutability
      player.loop = true;
      player.play();
    } catch (e) {
      console.log('Erreur lecture sonnerie:', e);
    }

    return () => {
      player.pause();
    };
  }, [call, player]);

  if (!call) return null;

  async function accept() {
    if (!call || handling || handledRef.current) {
      console.log('[incoming-call] accept ignored:', {
        callId: call?.id,
        handling,
        handled: handledRef.current,
      });
      return;
    }
    handledRef.current = true;
    console.log('[incoming-call] accept - envoi accepted pour', call.id);
    try {
      setHandling(true);
      const { call: currentCall } = await getCallWithParticipant(call.id);
      if (currentCall.status !== 'ringing') {
        console.log('[incoming-call] accept aborted - status:', currentCall.status);
        setError('Cet appel n’est plus disponible.');
        onClose();
        return;
      }
      await updateCallStatus(call.id, 'accepted');
      console.log('[incoming-call] accept - accepted envoyé pour', call.id);
      void dismissNotificationsByCallId(call.id);
      onClose();
      router.push({
        pathname: '/call/[callId]',
        params: {
          callId: call.id,
          conversationId: call.conversation_id,
        },
      });
    } catch (e) {
      handledRef.current = false;
      const message = e instanceof Error ? e.message : "Impossible d'accepter l'appel.";
      console.error('[incoming-call] accept failed:', call.id, e);
      setError(message);
    } finally {
      setHandling(false);
    }
  }

  async function decline() {
    if (!call || handling || handledRef.current) {
      console.log('[incoming-call] decline ignored:', {
        callId: call?.id,
        handling,
        handled: handledRef.current,
      });
      return;
    }
    handledRef.current = true;
    console.log('[incoming-call] decline - envoi declined pour', call.id);
    try {
      setHandling(true);
      const { call: currentCall } = await getCallWithParticipant(call.id);
      if (currentCall.status !== 'ringing') {
        console.log('[incoming-call] decline aborted - already terminal:', currentCall.status);
        onClose();
        return;
      }
      await endCall(call.id, 'declined', 'declined');
      console.log('[incoming-call] decline - declined envoyé pour', call.id);
      void dismissNotificationsByCallId(call.id);
      onClose();
    } catch (e) {
      handledRef.current = false;
      const message = e instanceof Error ? e.message : 'Impossible de refuser l’appel.';
      console.error('[incoming-call] decline failed:', call.id, e);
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
  title: { color: colors.text, fontSize: 24, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 15 },
  error: { color: '#EF4444', textAlign: 'center' },
  actions: { flexDirection: 'row', gap: 28, marginTop: 24 },
  button: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  declineButton: { backgroundColor: '#EF4444' },
  acceptButton: { backgroundColor: colors.accent },
});




