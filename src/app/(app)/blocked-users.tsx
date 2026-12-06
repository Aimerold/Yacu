import Avatar from '@/components/ui/Avatar'; // 👈 Import pour l'avatar
import type { BlockedUser } from '@/services/block.service';
import { getBlockedUsers, unblockUser } from '@/services/block.service';
import { colors } from '@/theme/tokens';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

function getUserLabel(user: BlockedUser): string {
  if ('display_name' in user && typeof user.display_name === 'string' && user.display_name.trim()) {
    return user.display_name;
  }
  if ('username' in user && typeof user.username === 'string' && user.username.trim()) {
    return user.username;
  }
  return user.id;
}

export default function BlockedUsersScreen() {
  const router = useRouter();

  const [users, setUsers] = useState<BlockedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');

  useFocusEffect(
    useCallback(() => {
      let active = true;

      async function load() {
        try {
          const result = await getBlockedUsers();
          if (active) {
            setUsers(result);
            setError('');
          }
        } catch {
          if (active) setError('Impossible de charger la liste.');
        } finally {
          if (active) setLoading(false);
        }
      }

      load();

      return () => {
        active = false;
      };
    }, [])
  );

  async function handleUnblock(userId: string) {
    if (busyId) return;
    setBusyId(userId);
    setError('');

    try {
      await unblockUser(userId);
      setUsers((previous) => previous.filter((user) => user.id !== userId));
    } catch {
      setError('Impossible de débloquer cet utilisateur. Réessaie.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <Text style={styles.back}>← Retour</Text>
        </Pressable>
        <Text style={styles.title}>Utilisateurs bloqués</Text>
        <Text style={styles.subtitle}>
          Les personnes que tu bloques ne peuvent plus t&apos;envoyer de messages
        </Text>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.accent} />
        </View>
      ) : (
        <FlatList
          data={users}
          keyExtractor={(item) => item.id}
          contentContainerStyle={users.length === 0 ? styles.emptyList : styles.list}
          renderItem={({ item }) => {
            const label = getUserLabel(item);
            const isBusy = busyId === item.id;

            return (
              <View style={styles.row}>
                <View style={styles.avatarWrapper}>
                  <Avatar name={label} uri={'avatar_url' in item ? item.avatar_url : null} size={46} />
                </View>

                <View style={styles.userInfo}>
                  <Text style={styles.userName} numberOfLines={1}>{label}</Text>
                  {'username' in item && typeof item.username === 'string' && (
                    <Text style={styles.username} numberOfLines={1}>@{item.username}</Text>
                  )}
                </View>

                <Pressable
                  onPress={() => handleUnblock(item.id)}
                  disabled={isBusy}
                  style={({ pressed }) => [
                    styles.unblockButton,
                    pressed && styles.unblockButtonPressed,
                    isBusy && styles.unblockButtonDisabled,
                  ]}
                >
                  {isBusy ? (
                    <ActivityIndicator size="small" color={colors.onAccent} />
                  ) : (
                    <Text style={styles.unblockText}>Débloquer</Text>
                  )}
                </Pressable>
              </View>
            );
          }}
          ListEmptyComponent={
            <View style={styles.centered}>
              <Text style={styles.emptyTitle}>Aucun utilisateur bloqué</Text>
              <Text style={styles.emptySubtitle}>
                Les personnes que tu bloques apparaîtront ici.
              </Text>
            </View>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: {
    paddingTop: 60,
    paddingHorizontal: 20,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.surface,
  },
  back: { color: colors.accent, fontSize: 16, marginBottom: 14 },
  title: { color: colors.text, fontSize: 26, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, marginTop: 8, lineHeight: 20 },
  error: { color: colors.accent, padding: 20, textAlign: 'center' },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
  list: { padding: 20, paddingBottom: 32 },
  emptyList: { flexGrow: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
    gap: 12,
  },
  avatarWrapper: {},
  userInfo: { flex: 1, minWidth: 0 },
  userName: { fontSize: 16, fontWeight: '600', color: colors.text },
  username: { fontSize: 13, color: colors.accent, marginTop: 3 },
  unblockButton: {
    backgroundColor: colors.accent,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  unblockButtonPressed: { opacity: 0.7 },
  unblockButtonDisabled: { opacity: 0.5 },
  unblockText: { color: colors.onAccent, fontSize: 13, fontWeight: '700' },
  emptyTitle: { fontSize: 17, fontWeight: '600', color: colors.text, textAlign: 'center', marginBottom: 8 },
  emptySubtitle: { fontSize: 14, color: colors.textSecondary, textAlign: 'center' },
});




