
import { supabase } from '@/lib/supabase';
import type { Call } from '@/services/call.service';
import { getLatestCall, startAudioCall, startVideoCall } from '@/services/call.service';
import { colors } from '@/theme/tokens';
import { formatCallDate, formatDuration } from '@/utils/format';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

type Props = {
  conversationId: string;
};

export default function CallHistory({ conversationId }: Props) {
  const router = useRouter();

  const [call, setCall] = useState<Call | null>(null);
  const [loading, setLoading] = useState(true);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const { data: sessionData } = await supabase.auth.getSession();

        if (active) {
          setCurrentUserId(sessionData.session?.user.id ?? null);
        }

        const latestCall = await getLatestCall(conversationId);

        if (active) {
          setCall(latestCall);
        }
      } catch (error) {
        console.error('Erreur lors du chargement de l’appel :', error);

        if (active) {
          setCall(null);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void load();

    const channel = supabase
      .channel(`call-history:${conversationId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'calls',
          filter: `conversation_id=eq.${conversationId}`,
        },
        () => {
          void getLatestCall(conversationId)
            .then((latestCall) => {
              if (active) {
                setCall(latestCall);
              }
            })
            .catch(() => undefined);
        }
      )
      .subscribe();

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [conversationId]);

  if (loading) {
    return (
      <View style={styles.container}>
        <ActivityIndicator size="small" color={colors.accent} />
      </View>
    );
  }

  if (!call) return null;

  const isIncoming = currentUserId !== null && call.callee_id === currentUserId;
  const isCancelled = call.status === 'missed' && call.end_reason === 'cancelled' && !isIncoming;

  const label = (() => {
    const prefix = call.mode === 'video' ? 'Video call' : 'Call';
    if (isCancelled) return `${prefix} cancelled`;
    if (call.status === 'missed') return `${prefix} missed`;
    if (call.status === 'declined') return `${prefix} declined`;
    if (call.status === 'busy') return 'Busy';
    if (call.status === 'failed') return `${prefix} failed`;
    if (call.status === 'ended') {
      return isIncoming ? `Incoming ${prefix.toLowerCase()}` : `Outgoing ${prefix.toLowerCase()}`;
    }
    return prefix;
  })();

  const iconColor = (() => {
    if (['missed', 'declined', 'busy'].includes(call.status)) return '#EF4444';
    if (isCancelled) return colors.textMuted;
    if (call.status === 'failed') return colors.accent;
    return colors.text;
  })();

  const duration = (() => {
    if (!call.started_at || !call.ended_at) return null;

    const startedAt = new Date(call.started_at).getTime();
    const endedAt = new Date(call.ended_at).getTime();
    const seconds = Math.max(0, Math.round((endedAt - startedAt) / 1000));

    return formatDuration(seconds);
  })();

  const callDate = call.created_at ? formatCallDate(call.created_at) : '';

  async function openCall() {
    const currentCall = call;

    if (!currentCall) return;

    if (
      currentCall.status === 'ringing' ||
      currentCall.status === 'accepted'
    ) {
      router.push({
        pathname: '/call/[callId]',
        params: {
          callId: currentCall.id,
          conversationId: currentCall.conversation_id,
        },
      });
      return;
    }

    try {
      if (currentCall.callee_id === null) {
        // Les appels de groupe ne supportent pas encore le rappel.
        return;
      }

      const calleeId = isIncoming
        ? currentCall.caller_id
        : currentCall.callee_id;

      const startFn = currentCall.mode === 'video' ? startVideoCall : startAudioCall;
      const newCall = await startFn(
        currentCall.conversation_id,
        calleeId
      );

      router.push({
        pathname: '/call/[callId]',
        params: {
          callId: newCall.id,
          conversationId: currentCall.conversation_id,
        },
      });
    } catch (e) {
      console.error('Impossible de relancer l’appel :', e);
    }
  }

  function renderIcon() {
    const currentCall = call;
    if (!currentCall) return null;

    const color = iconColor;

    if (['missed', 'declined', 'busy'].includes(currentCall.status)) {
      return <Ionicons name="call" size={18} color={color} />;
    }

    if (isCancelled) {
      return <Ionicons name="call-outline" size={18} color={color} />;
    }

    if (currentCall.status === 'failed') {
      return <Ionicons name="alert-circle" size={18} color={color} />;
    }

    const arrow = isIncoming ? 'arrow-down' : 'arrow-up';

    return (
      <View style={styles.iconStack}>
        <Ionicons name="call" size={18} color={color} />
        <Ionicons
          name={arrow}
          size={10}
          color={color}
          style={styles.iconArrow}
        />
      </View>
    );
  }

  return (
    <Pressable style={styles.container} onPress={openCall}>
      {renderIcon()}

      <Text style={styles.label}>{label}</Text>

      {duration ? (
        <Text style={styles.duration}>{duration}</Text>
      ) : null}

      <Text style={styles.time}>{callDate}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  iconStack: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconArrow: {
    position: 'absolute',
    bottom: -2,
    right: -3,
  },
  label: {
    color: colors.textSecondary,
    fontSize: 14,
    flex: 1,
  },
  duration: {
    color: colors.textSecondary,
    fontSize: 12,
  },
  time: {
    color: colors.textSecondary,
    fontSize: 12,
  },
});
