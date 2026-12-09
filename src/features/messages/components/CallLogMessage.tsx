import { startAudioCall } from '@/services/call.service';
import { colors } from '@/theme/tokens';
import { formatDuration } from '@/utils/format';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useCallback, useMemo } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

type CallLogPayload = {
  callerId: string;
  calleeId: string;
  status: string;
  endReason: string | null;
  durationSeconds: number;
};

type Props = {
  myId: string | null;
  content: string | null;
  conversationId: string;
  disabled?: boolean;
};

export default function CallLogMessage({
  myId,
  content,
  conversationId,
  disabled,
}: Props) {
  const router = useRouter();

  const payload = useMemo<CallLogPayload | null>(() => {
    if (!content) return null;

    try {
      const parsed = JSON.parse(content) as unknown;

      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        'callerId' in parsed &&
        'calleeId' in parsed &&
        'status' in parsed
      ) {
        return parsed as CallLogPayload;
      }
    } catch {
      // Ignorer le JSON invalide
    }

    return null;
  }, [content]);

  const direction = useMemo(() => {
    if (!payload || !myId) return null;
    return payload.callerId === myId ? 'outgoing' : 'incoming';
  }, [payload, myId]);

  const label = useMemo(() => {
    if (!payload || !direction) return 'Appel';

    const { status, endReason, durationSeconds } = payload;

    if (status === 'ended') {
      const duration = formatDuration(durationSeconds);
      return direction === 'outgoing'
        ? `Appel sortant · ${duration}`
        : `Appel entrant · ${duration}`;
    }

    if (status === 'missed') {
      if (endReason === 'cancelled' && direction === 'outgoing') {
        return 'Appel annulé';
      }
      return 'Appel manqué';
    }

    if (status === 'declined') return 'Appel refusé';
    if (status === 'busy') return 'Occupé';
    if (status === 'failed') return 'Appel échoué';

    return direction === 'outgoing' ? 'Appel sortant' : 'Appel entrant';
  }, [payload, direction]);

  const handlePress = useCallback(async () => {
    if (disabled || !payload || !conversationId) return;

    const calleeId = myId === payload.callerId ? payload.calleeId : payload.callerId;

    try {
      const call = await startAudioCall(conversationId, calleeId);

      router.push({
        pathname: '/call/[callId]',
        params: {
          callId: call.id,
          conversationId,
        },
      });
    } catch (e) {
      console.error('Impossible de relancer l’appel :', e);
    }
  }, [disabled, payload, conversationId, myId, router]);

  if (!payload) {
    return (
      <View style={styles.container}>
        <Text style={styles.text}>Appel</Text>
      </View>
    );
  }

  return (
    <Pressable
      style={styles.container}
      onPress={handlePress}
      disabled={disabled}
    >
      <View style={styles.inner}>
        <Ionicons name="call" size={14} color={colors.textSecondary} />
        <Text style={styles.text}>{label}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    alignSelf: 'center',
    marginVertical: 8,
  },
  inner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: colors.surface,
  },
  text: {
    color: colors.textSecondary,
    fontSize: 13,
    textAlign: 'center',
  },
});
