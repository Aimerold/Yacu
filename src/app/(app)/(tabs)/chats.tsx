import { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import AppHeader from '@/components/layout/AppHeader';
import Avatar from '@/components/ui/Avatar';
import {
  getCurrentUserId,
  getMyConversations,
} from '@/services/conversation.service';
import type { ConversationSummary } from '@/services/conversation.service';
import { useConversationListLive } from '@/features/messages/hooks/useConversationListLive';
import type { ConversationLiveState } from '@/features/messages/hooks/useConversationListLive';
import { subscribeToMyMessages } from '@/services/message.service';
import { formatListTime } from '@/utils/format';
import { colors } from '@/theme/tokens';



function previewOf(
  conversation: ConversationSummary,
  live: ConversationLiveState | undefined
): string {
  const isGroup = conversation.type === 'group';
  const prefix = isGroup && live?.name ? `${live.name} ` : '';

  if (live?.recording) {
    return `${prefix}enregistre un message vocal…`;
  }

  if (live?.typing) {
    return `${prefix}en train d'écrire…`;
  }

  const last = conversation.last_message;

  if (!last) return 'Aucun message';

  const text =
    last.type === 'image'
      ? '📷 Photo'
      : last.type === 'file'
        ? '📎 Fichier'
        : last.type === 'audio'
          ? '🎙️ Message vocal'
          : last.type === 'call_log'
            ? '📞 Appel'
            : last.content ?? '';

  return last.mine ? `Toi : ${text}` : text;
}



function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}



export default function ChatsScreen() {
  const router = useRouter();


  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [myId, setMyId] = useState<string | null>(null);
  const reloadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);



  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);


    try {
      const [result, me] = await Promise.all([
        getMyConversations(),
        getCurrentUserId(),
      ]);
      setConversations(result);
      setMyId(me);
      setError('');
    } catch (e) {
      const message =
        e instanceof Error ? e.message : 'Erreur inconnue.';


      console.log('[Yacu Chats] Erreur:', e);
      setError(`Impossible de charger tes conversations : ${message}`);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);



  useFocusEffect(
    useCallback(() => {
      load();


      const unsubscribe = subscribeToMyMessages(() => {
        if (reloadTimer.current) clearTimeout(reloadTimer.current);
        reloadTimer.current = setTimeout(() => load(), 400);
      });


      return () => {
        if (reloadTimer.current) clearTimeout(reloadTimer.current);
        unsubscribe();
      };
    }, [load])
  );



  const trimmedQuery = query.trim();



  const filtered = useMemo(() => {
    const needle = normalize(trimmedQuery);


    if (!needle) return conversations;


    return conversations.filter((conversation) => {
      const directName =
        conversation.other_user?.display_name ??
        conversation.other_user?.username ??
        '';


      const groupName = conversation.name ?? '';


      return normalize(`${directName} ${groupName}`).includes(needle);
    });
  }, [conversations, trimmedQuery]);



  // Limite : on ouvre un canal Realtime `conversation:<id>` par conversation
  // affichée, mais on plafonne à 20 canaux pour ne pas saturer la connexion
  // Realtime. Les canaux des conversations qui sortent de ce slice sont fermés.
  // À terme on pourra affiner avec `onViewableItemsChanged` pour ne suivre que
  // les éléments réellement visibles à l'écran.
  const visibleConversationIds = useMemo(
    () => filtered.map((conversation) => conversation.id),
    [filtered]
  );

  const liveStates = useConversationListLive(visibleConversationIds, myId);



  function openConversation(conversationId: string) {
    router.push({
      pathname: '/chat/[conversationId]',
      params: { conversationId },
    });
  }



  function openCreateGroup() {
    router.push('/create-group');
  }



  const noResults = conversations.length > 0 && !!trimmedQuery;



  return (
    <View style={styles.container}>
      <AppHeader showNewsButton />


      <View style={styles.body}>
        <View style={styles.titleRow}>
          <Text style={styles.title}>Conversations</Text>


          <Pressable
            style={styles.createGroupButton}
            onPress={openCreateGroup}
            accessibilityLabel="Créer un groupe"
          >
            <Ionicons name="people" size={18} color={colors.onAccent} />
            <Text style={styles.createGroupText}>Groupe</Text>
          </Pressable>
        </View>


        <View style={styles.searchBar}>
          <Ionicons name="search" size={18} color={colors.textMuted} />
          <TextInput
            style={styles.searchInput}
            placeholder="Rechercher une conversation..."
            placeholderTextColor={colors.textMuted}
            value={query}
            onChangeText={setQuery}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
          />
          {query.length > 0 && (
            <Pressable
              onPress={() => setQuery('')}
              hitSlop={10}
              accessibilityLabel="Effacer la recherche"
            >
              <Ionicons name="close-circle" size={18} color={colors.textMuted} />
            </Pressable>
          )}
        </View>


        {loading ? (
          <ActivityIndicator
            color={colors.accent}
            size="large"
            style={styles.loader}
          />
        ) : (
          <FlatList
            data={filtered}
            keyExtractor={(item) => item.id}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={
              filtered.length === 0 ? styles.emptyContainer : undefined
            }
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => load(true)}
                tintColor={colors.accent}
              />
            }
            ListEmptyComponent={
              <View style={styles.empty}>
                <Text style={styles.emptyTitle}>
                  {error ||
                    (noResults
                      ? `Aucun résultat pour « ${trimmedQuery} »`
                      : 'Aucune conversation')}
                </Text>
                {!error && !noResults && (
                  <Text style={styles.emptyText}>
                    Va dans Contacts, ouvre un profil et appuie sur « Envoyer un
                    message ».
                  </Text>
                )}
              </View>
            }
            renderItem={({ item }) => {
              const isGroup = item.type === 'group';
              const name = isGroup
                ? item.name || 'Groupe'
                : item.other_user?.display_name ||
                  item.other_user?.username ||
                  'Utilisateur';
              const hasUnread = item.unread_count > 0;
              const time = item.last_message
                ? formatListTime(item.last_message.created_at)
                : '';
              const live = liveStates.get(item.id);
              const isLive = live?.typing || live?.recording;


              return (
                <Pressable
                  style={styles.row}
                  testID={`conversation-${item.id}`}
                  onPress={() => openConversation(item.id)}
                >
                  <View style={styles.avatarWrap}>
                    <Avatar
                      name={name}
                      uri={isGroup ? item.avatar_url : item.other_user?.avatar_url}
                      size={48}
                    />
                  </View>


                  <View style={styles.rowText}>
                    <View style={styles.rowTop}>
                      <Text style={styles.name} numberOfLines={1}>
                        {name}
                      </Text>
                      {!!time && (
                        <Text
                          style={[styles.time, hasUnread && styles.timeUnread]}
                        >
                          {time}
                        </Text>
                      )}
                    </View>


                    <View style={styles.rowBottom}>
                      <Text
                        style={[
                          styles.preview,
                          hasUnread && styles.previewUnread,
                          isLive && styles.previewLive,
                        ]}
                        numberOfLines={1}
                      >
                        {previewOf(item, live)}
                      </Text>
                      {hasUnread && !isLive && (
                        <View style={styles.badge}>
                          <Text style={styles.badgeText}>
                            {item.unread_count > 99 ? '99+' : item.unread_count}
                          </Text>
                        </View>
                      )}
                    </View>
                  </View>
                </Pressable>
              );
            }}
          />
        )}
      </View>
    </View>
  );
}



const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  body: {
    flex: 1,
    paddingHorizontal: 20,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
    marginBottom: 14,
  },
  title: {
    color: colors.text,
    fontSize: 26,
    fontWeight: '700',
  },
  createGroupButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.accent,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  createGroupText: {
    color: colors.onAccent,
    fontSize: 14,
    fontWeight: '700',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingHorizontal: 14,
    minHeight: 46,
    marginBottom: 16,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontSize: 15,
    paddingVertical: 10,
  },
  loader: {
    marginTop: 40,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
  },
  avatarWrap: {
    marginRight: 14,
  },
  rowText: {
    flex: 1,
  },
  rowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rowBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
    gap: 8,
  },
  name: {
    flex: 1,
    color: colors.text,
    fontSize: 16,
    fontWeight: '600',
  },
  time: {
    color: colors.textMuted,
    fontSize: 12,
    marginLeft: 8,
  },
  timeUnread: {
    color: colors.accent,
  },
  preview: {
    flex: 1,
    color: colors.textSecondary,
    fontSize: 14,
  },
  previewUnread: {
    color: colors.text,
    fontWeight: '600',
  },
  previewLive: {
    color: colors.accent,
    fontStyle: 'italic',
  },
  badge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  badgeText: {
    color: colors.onAccent,
    fontSize: 12,
    fontWeight: '700',
  },
  emptyContainer: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  empty: {
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '600',
    textAlign: 'center',
  },
  emptyText: {
    color: colors.textSecondary,
    marginTop: 10,
    textAlign: 'center',
  },
});