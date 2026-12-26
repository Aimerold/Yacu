import { startAudioCall, startVideoCall } from '@/services/call.service';
import { colors } from '@/theme/tokens';
import { formatDuration, formatMessageTime } from '@/utils/format';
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
  mode?: string;
};

type Props = {
  myId: string | null;
  content: string | null;
  conversationId: string;
  createdAt: string;
  mine: boolean;
  disabled?: boolean;
};

type IconName = React.ComponentProps<typeof Ionicons>['name'];

export default function CallLogMessage({
  myId,
  content,
  conversationId,
  createdAt,
  mine,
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

  const { label, sublabel, icon, iconColor, isError } = useMemo(() => {
    if (!payload || !direction) {
      return {
        label: 'Call',
        sublabel: formatMessageTime(createdAt),
        icon: 'call-outline' as IconName,
        iconColor: mine ? colors.onAccent : colors.text,
        isError: false,
      };
    }

    const { status, endReason, durationSeconds, mode } = payload;
    const time = formatMessageTime(createdAt);
    const isVideo = mode === 'video';
    const callPrefix = isVideo ? 'Video call' : 'Call';

    if (status === 'ended') {
      const duration = formatDuration(durationSeconds);
      return {
        label: direction === 'outgoing' ? `Outgoing ${callPrefix.toLowerCase()}` : `Incoming ${callPrefix.toLowerCase()}`,
        sublabel: `${duration} · ${time}`,
        icon:
          direction === 'outgoing'
            ? ('arrow-up-outline' as IconName)
            : ('arrow-down-outline' as IconName),
        iconColor: mine ? colors.onAccent : colors.text,
        isError: false,
      };
    }

    if (status === 'missed') {
      if (endReason === 'cancelled' && direction === 'outgoing') {
        return {
          label: `${callPrefix} cancelled`,
          sublabel: time,
          icon: 'close-outline' as IconName,
          iconColor: '#EF4444',
          isError: true,
        };
      }
      return {
        label: `${callPrefix} missed`,
        sublabel: time,
        icon: 'call' as IconName,
        iconColor: '#EF4444',
        isError: true,
      };
    }

    if (status === 'declined') {
      return {
        label: 'Call declined',
        sublabel: time,
        icon: 'close-circle-outline' as IconName,
        iconColor: '#EF4444',
        isError: true,
      };
    }

    if (status === 'busy') {
      return {
        label: 'Busy',
        sublabel: time,
        icon: 'time-outline' as IconName,
        iconColor: '#EF4444',
        isError: true,
      };
    }

    if (status === 'failed') {
      return {
        label: 'Call failed',
        sublabel: time,
        icon: 'alert-circle-outline' as IconName,
        iconColor: '#EF4444',
        isError: true,
      };
    }

    return {
      label: direction === 'outgoing' ? 'Outgoing call' : 'Incoming call',
      sublabel: time,
      icon:
        direction === 'outgoing'
          ? ('arrow-up-outline' as IconName)
          : ('arrow-down-outline' as IconName),
      iconColor: mine ? colors.onAccent : colors.text,
      isError: false,
    };
  }, [payload, direction, createdAt, mine]);

  const handlePress = useCallback(async () => {
    if (disabled || !payload || !conversationId) return;

    const calleeId = myId === payload.callerId ? payload.calleeId : payload.callerId;

    try {
      const startFn = payload.mode === 'video' ? startVideoCall : startAudioCall;
      const call = await startFn(conversationId, calleeId);

      router.push({
        pathname: '/call/[callId]',
        params: {
          callId: call.id,
          conversationId,
        },
      });
    } catch (e) {
      console.error('Unable to call again:', e);
    }
  }, [disabled, payload, conversationId, myId, router]);

  const bubbleStyle = mine ? styles.bubbleMine : styles.bubbleTheirs;

  if (!payload) {
    return (
      <View
        style={[
          styles.container,
          mine ? styles.containerMine : styles.containerTheirs,
        ]}
      >
        <View style={[styles.bubble, bubbleStyle]}>
          <Ionicons
            name="call-outline"
            size={18}
            color={mine ? colors.onAccent : colors.text}
          />
          <Text style={[styles.text, mine ? styles.textMine : styles.textTheirs]}>
            Call
          </Text>
        </View>
      </View>
    );
  }

  return (
    <Pressable
      style={[
        styles.container,
        mine ? styles.containerMine : styles.containerTheirs,
      ]}
      onPress={handlePress}
      disabled={disabled}
    >
      <View style={[styles.bubble, bubbleStyle]}>
        <Ionicons name={icon} size={18} color={iconColor} />
        <View style={styles.content}>
          <Text
            style={[
              styles.text,
              mine ? styles.textMine : styles.textTheirs,
              isError && styles.textError,
            ]}
            numberOfLines={1}
          >
            {label}
          </Text>
          {!!sublabel && (
            <Text
              style={[
                styles.subtext,
                mine ? styles.subtextMine : styles.subtextTheirs,
              ]}
            >
              {sublabel}
            </Text>
          )}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    marginVertical: 8,
    maxWidth: '80%',
  },
  containerMine: {
    alignSelf: 'flex-end',
  },
  containerTheirs: {
    alignSelf: 'flex-start',
  },
  bubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
    maxWidth: '100%',
  },
  bubbleMine: {
    backgroundColor: colors.accent,
    borderBottomRightRadius: 4,
  },
  bubbleTheirs: {
    backgroundColor: colors.surface,
    borderBottomLeftRadius: 4,
  },
  content: {
    flexShrink: 1,
  },
  text: {
    fontSize: 14,
    fontWeight: '600',
  },
  textMine: {
    color: colors.onAccent,
  },
  textTheirs: {
    color: colors.text,
  },
  textError: {
    color: '#EF4444',
  },
  subtext: {
    fontSize: 12,
    marginTop: 2,
  },
  subtextMine: {
    color: '#5A3511',
  },
  subtextTheirs: {
    color: colors.textSecondary,
  },
});
