import Avatar from '@/components/ui/Avatar';
import { getCallHistory, startAudioCall, startVideoCall } from '@/services/call.service';
import { colors } from '@/theme/tokens';
import { formatCallDate, formatDuration } from '@/utils/format';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
    ActivityIndicator,
    FlatList,
    Pressable,
    StyleSheet,
    Text,
    View,
} from 'react-native';




type CallHistoryItem = {
  id: string;
  conversationId: string;
  callerId: string;
  calleeId: string;
  status: string;
  endReason: string | null;
  type: string;
  mode: string;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
  isIncoming: boolean;
  participantName: string;
  participantAvatar: string | null;
};


export default function CallsScreen() {
  const router = useRouter();
  const [calls, setCalls] = useState<CallHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const history = await getCallHistory();

        if (active) setCalls(history);
      } catch (e) {
        const message =
          e instanceof Error ? e.message : 'Impossible de charger les appels.';

        if (active) setError(message);
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();

    return () => {
      active = false;
    };
  }, []);

  function formatDurationForItem(item: CallHistoryItem) {
    if (!item.startedAt || !item.endedAt) return null;

    const startedAt = new Date(item.startedAt).getTime();
    const endedAt = new Date(item.endedAt).getTime();

    const seconds = Math.max(
      0,
      Math.round((endedAt - startedAt) / 1000)
    );

    return formatDuration(seconds);
  }

  function getLabel(item: CallHistoryItem) {
    const isCancelled = item.status === 'missed' && item.endReason === 'cancelled' && !item.isIncoming;
    const prefix = item.mode === 'video' ? 'Appel vidéo' : 'Appel';

    if (isCancelled) return `${prefix} annulé`;
    if (item.status === 'missed') return `${prefix} manqué`;
    if (item.status === 'declined') return `${prefix} refusé`;
    if (item.status === 'busy') return 'Appel occupé';
    if (item.status === 'failed') return `${prefix} échoué`;
    if (item.status === 'ended') return item.isIncoming ? `${prefix} entrant` : `${prefix} sortant`;

    return item.isIncoming ? `${prefix} entrant` : `${prefix} sortant`;
  }

  function getIconName(item: CallHistoryItem): keyof typeof Ionicons.glyphMap {
    const isCancelled = item.status === 'missed' && item.endReason === 'cancelled' && !item.isIncoming;

    if (['missed', 'declined', 'busy'].includes(item.status)) return 'call';
    if (isCancelled) return 'call-outline';
    if (item.status === 'failed') return 'alert-circle';
    if (item.status === 'ended') return 'call';

    return item.isIncoming ? 'call' : 'call';
  }

  function renderIcon(item: CallHistoryItem) {
    const isCancelled = item.status === 'missed' && item.endReason === 'cancelled' && !item.isIncoming;

    if (item.status === 'ended') {
      const arrow = item.isIncoming ? 'arrow-down' : 'arrow-up';

      return (
        <View style={styles.iconStack}>
          <Ionicons name="call" size={18} color={colors.text} />
          <Ionicons
            name={arrow}
            size={10}
            color={colors.text}
            style={styles.iconArrow}
          />
        </View>
      );
    }

    if (['missed', 'declined', 'busy'].includes(item.status)) {
      return <Ionicons name={getIconName(item)} size={18} color="#EF4444" />;
    }

    if (isCancelled) {
      return <Ionicons name="call-outline" size={18} color={colors.textMuted} />;
    }

    if (item.status === 'failed') {
      return <Ionicons name="alert-circle" size={18} color={colors.accent} />;
    }

    return <Ionicons name="call" size={18} color={colors.text} />;
  }

  async function handleCallPress(item: CallHistoryItem) {
    try {
      const calleeId = item.isIncoming ? item.callerId : item.calleeId;

      const startFn = item.mode === 'video' ? startVideoCall : startAudioCall;
      const call = await startFn(item.conversationId, calleeId);

      router.push({
        pathname: '/call/[callId]',
        params: {
          callId: call.id,
          conversationId: item.conversationId,
        },
      });
    } catch (e) {
      const message =
        e instanceof Error
          ? e.message
          : "Impossible de relancer l'appel.";

      setError(message);
    }
  }


  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.accent} />
      </View>
    );
  }


  if (error) {
    return (
      <View style={styles.center}>
        <Text style={styles.error}>{error}</Text>
      </View>
    );
  }




  return (
    <View style={styles.container}>
      <Text style={styles.title}>Appels</Text>

      <FlatList
        data={calls}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => (
          <Pressable
            style={styles.row}
            onPress={() => handleCallPress(item)}
          >
            <Avatar
              name={item.participantName}
              uri={item.participantAvatar}
              size={48}
            />


            <View style={styles.details}>
              <Text style={styles.name}>{item.participantName}</Text>
              <Text style={styles.status}>{getLabel(item)}</Text>
            </View>


            <View style={styles.right}>
              <Text style={styles.date}>{formatCallDate(item.createdAt)}</Text>

              {formatDurationForItem(item) ? (
                <Text style={styles.duration}>{formatDurationForItem(item)}</Text>
              ) : null}

              {renderIcon(item)}
            </View>
          </Pressable>
        )}
        ListEmptyComponent={
          <Text style={styles.empty}>Aucun appel pour le moment.</Text>
        }
      />
    </View>
  );
}



const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    paddingHorizontal: 16,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  title: {
    color: colors.text,
    fontSize: 28,
    fontWeight: '700',
    marginVertical: 20,
  },
  list: {
    paddingBottom: 24,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
  },
  details: {
    flex: 1,
    gap: 2,
  },
  name: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '600',
  },
  status: {
    color: colors.textSecondary,
    fontSize: 13,
  },
  right: {
    alignItems: 'flex-end',
    gap: 4,
  },
  duration: {
    color: colors.textSecondary,
    fontSize: 12,
  },
  date: {
    color: colors.textSecondary,
    fontSize: 12,
  },
  empty: {
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: 40,
  },
  error: {
    color: '#EF4444',
    textAlign: 'center',
    paddingHorizontal: 24,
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
});
