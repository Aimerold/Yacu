import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import AppHeader from '@/components/layout/AppHeader';
import Avatar from '@/components/ui/Avatar';

import type { GroupMember } from '@/services/group.service';
import {
  demoteFromAdmin,
  getGroupMembers,
  leaveGroup,
  promoteToAdmin,
  removeGroupMember,
} from '@/services/group.service';

import {
  getCurrentUserId,
  getGroupById,
  type ConversationSummary,
} from '@/services/conversation.service';
import { colors } from '@/theme/tokens';

export default function GroupInfoScreen() {
  const router = useRouter();
  const { conversationId } = useLocalSearchParams<{
    conversationId: string;
  }>();

  const [members, setMembers] = useState<GroupMember[]>([]);
  const [myId, setMyId] = useState<string | null>(null);
  const [group, setGroup] = useState<ConversationSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState('');

  // Cette fonction récupère les données sans modifier directement le state.
  const fetchGroupData = useCallback(async () => {
    if (!conversationId) {
      throw new Error('Group ID not found.');
    }

    const [result, groupResult, userId] = await Promise.all([
      getGroupMembers(conversationId),
      getGroupById(conversationId),
      getCurrentUserId(),
    ]);

    return { result, groupResult, userId };
  }, [conversationId]);

  // Chargement initial : les mises à jour d'état sont faites après la réponse réseau.
  useEffect(() => {
    let active = true;

    fetchGroupData()
      .then(({ result, groupResult, userId }) => {
        if (!active) return;

        setMembers(result);
        setGroup(groupResult);
        setMyId(userId);
        setError('');
      })
      .catch((e: unknown) => {
        if (!active) return;

        const message =
          e instanceof Error ? e.message : 'Unknown error.';

        console.log('[Yacu GroupInfo] Erreur:', e);
        setError(message);
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [fetchGroupData]);

  // Rechargement manuel après une action ou un geste de rafraîchissement.
  const load = useCallback(async (isRefresh = false) => {
    if (!conversationId) return;

    if (isRefresh) {
      setRefreshing(true);
    }

    try {
      const { result, groupResult, userId } = await fetchGroupData();

      setMembers(result);
      setGroup(groupResult);
      setMyId(userId);
      setError('');
    } catch (e) {
      const message =
        e instanceof Error ? e.message : 'Unknown error.';

      console.log('[Yacu GroupInfo] Erreur:', e);
      setError(message);
    } finally {
      if (isRefresh) {
        setRefreshing(false);
      } else {
        setLoading(false);
      }
    }
  }, [conversationId, fetchGroupData]);

  const isAdmin =
    !!myId &&
    members.some(
      (member) =>
        member.user_id === myId &&
        member.role === 'admin'
    );

  async function handleRemove(member: GroupMember) {
    if (!conversationId) return;

    Alert.alert(
      'Remove member',
      `Remove ${
        member.display_name || member.username
      } from the group?`,
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                await removeGroupMember(
                  conversationId,
                  member.user_id
                );

                await load(true);
              } catch (e) {
                const message =
                  e instanceof Error
                    ? e.message
                    : 'Unable to remove this member.';

                console.log(
                  '[Yacu GroupInfo] Erreur retirer membre:',
                  e
                );

                Alert.alert('Error', message);
              }
            })();
          },
        },
      ]
    );
  }

  function handleLeave() {
    if (!conversationId || leaving) return;

    Alert.alert(
      'Leave group',
      'You will no longer see new messages in this group.',
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Leave',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setLeaving(true);

              try {
                await leaveGroup(conversationId);

                router.replace('/chats');
              } catch (e) {
                const message =
                  e instanceof Error
                    ? e.message
                    : 'Unable to leave the group.';

                console.log(
                  '[Yacu GroupInfo] Erreur quitter groupe:',
                  e
                );

                Alert.alert('Error', message);
              } finally {
                setLeaving(false);
              }
            })();
          },
        },
      ]
    );
  }

  function handlePromote(member: GroupMember) {
    if (!conversationId) return;

    const name = member.display_name || member.username;

    Alert.alert(
      'Promote to admin',
      `Give ${name} admin rights?`,
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Promote',
          onPress: () => {
            void (async () => {
              try {
                await promoteToAdmin(
                  conversationId,
                  member.user_id
                );

                await load(true);
              } catch (e) {
                const message =
                  e instanceof Error
                    ? e.message
                    : 'Unable to promote this member.';

                console.log(
                  '[Yacu GroupInfo] Erreur promote:',
                  e
                );

                Alert.alert('Error', message);
              }
            })();
          },
        },
      ]
    );
  }

  function handleDemote(member: GroupMember) {
    if (!conversationId) return;

    const name = member.display_name || member.username;

    Alert.alert(
      'Demote',
      `Remove admin rights from ${name}?`,
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Demote',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                await demoteFromAdmin(
                  conversationId,
                  member.user_id
                );

                await load(true);
              } catch (e) {
                const message =
                  e instanceof Error
                    ? e.message
                    : 'Unable to demote this member.';

                console.log(
                  '[Yacu GroupInfo] Erreur demote:',
                  e
                );

                Alert.alert('Error', message);
              }
            })();
          },
        },
      ]
    );
  }

  function renderMember({ item }: { item: GroupMember }) {
    const isMe = item.user_id === myId;
    const name = item.display_name || item.username;

    return (
      <View style={styles.memberRow}>
        <Avatar
          name={name}
          uri={item.avatar_url}
          size={44}
        />

        <View style={styles.memberText}>
          <Text
            style={styles.memberName}
            numberOfLines={1}
          >
            {name}
            {isMe ? ' · You' : ''}
          </Text>

          <Text
            style={styles.memberUsername}
            numberOfLines={1}
          >
            @{item.username}
          </Text>
        </View>

        <Text style={styles.role}>
          {item.role === 'admin' ? 'Admin' : 'Member'}
        </Text>

        {isAdmin && !isMe && (
          <View style={styles.memberActions}>
            {item.role === 'admin' ? (
              <Pressable
                onPress={() => handleDemote(item)}
                hitSlop={10}
                accessibilityLabel={`Demote ${name}`}
                style={styles.actionButton}
              >
                <Ionicons
                  name="shield-outline"
                  size={20}
                  color={colors.textSecondary}
                />
              </Pressable>
            ) : (
              <Pressable
                onPress={() => handlePromote(item)}
                hitSlop={10}
                accessibilityLabel={`Promote ${name} to admin`}
                style={styles.actionButton}
              >
                <Ionicons
                  name="shield"
                  size={20}
                  color={colors.accent}
                />
              </Pressable>
            )}

            <Pressable
              onPress={() => handleRemove(item)}
              hitSlop={10}
              accessibilityLabel={`Remove ${name} from the group`}
              style={styles.actionButton}
            >
              <Ionicons
                name="person-remove"
                size={20}
                color="#ef4444"
              />
            </Pressable>
          </View>
        )}
      </View>
    );
  }

  function renderHeader() {
    const groupName = group?.name ?? 'Group';

    return (
      <View>
        <View style={styles.groupHeader}>
          <Avatar
            name={groupName}
            uri={group?.avatar_url}
            size={80}
          />

          <View style={styles.groupHeaderText}>
            <Text
              style={styles.groupName}
              numberOfLines={1}
            >
              {groupName}
            </Text>

            <Text style={styles.groupMeta}>
              {members.length} member
              {members.length > 1 ? 's' : ''}
            </Text>
          </View>
        </View>

        {isAdmin && (
          <Pressable
            style={styles.editPhotoButton}
            onPress={() =>
              router.push({
                pathname:
                  '/group/[conversationId]/edit-group',
                params: { conversationId },
              })
            }
            accessibilityLabel="Change group photo"
          >
            <Ionicons
              name="camera"
              size={18}
              color={colors.onAccent}
            />

            <Text style={styles.editPhotoText}>
              Change photo
            </Text>
          </Pressable>
        )}

        <Text style={styles.title}>
          Group members
        </Text>

        {error ? (
          <Text style={styles.error}>{error}</Text>
        ) : null}

        <Text style={styles.count}>
          {members.length} member
          {members.length > 1 ? 's' : ''}
        </Text>

        {isAdmin && (
          <Pressable
            style={styles.addMembersButton}
            onPress={() =>
              router.push({
                pathname:
                  '/group/[conversationId]/add-members',
                params: { conversationId },
              })
            }
            accessibilityLabel="Add members"
          >
            <Ionicons
              name="person-add"
              size={18}
              color={colors.onAccent}
            />

            <Text style={styles.addMembersText}>
              Add members
            </Text>
          </Pressable>
        )}

        {isAdmin && (
          <Pressable
            style={styles.editGroupButton}
            onPress={() =>
              router.push({
                pathname:
                  '/group/[conversationId]/edit-group',
                params: { conversationId },
              })
            }
            accessibilityLabel="Edit group"
          >
            <Ionicons
              name="create-outline"
              size={18}
              color={colors.onAccent}
            />

            <Text style={styles.editGroupText}>
              Edit group
            </Text>
          </Pressable>
        )}
      </View>
    );
  }

  function renderFooter() {
    return (
      <View style={styles.footer}>
        {!isAdmin && (
          <Pressable
            style={[
              styles.leaveButton,
              leaving && styles.leaveButtonDisabled,
            ]}
            onPress={handleLeave}
            disabled={leaving}
            accessibilityLabel="Leave group"
          >
            {leaving ? (
              <ActivityIndicator
                size="small"
                color="#ef4444"
              />
            ) : (
              <Ionicons
                name="log-out-outline"
                size={20}
                color="#ef4444"
              />
            )}

            <Text style={styles.leaveText}>
              {leaving
                ? 'Leaving...'
                : 'Leave group'}
            </Text>
          </Pressable>
        )}
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <AppHeader />

      {loading ? (
        <ActivityIndicator
          color={colors.accent}
          size="large"
          style={styles.loader}
        />
      ) : (
        <FlatList
          data={members}
          keyExtractor={(item) => item.user_id}
          renderItem={renderMember}
          ListHeaderComponent={renderHeader}
          ListFooterComponent={renderFooter}
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => load(true)}
              tintColor={colors.accent}
            />
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },

  content: {
    paddingHorizontal: 20,
    paddingBottom: 40,
  },

  loader: {
    marginTop: 40,
  },

  title: {
    color: colors.text,
    fontSize: 26,
    fontWeight: '700',
    marginTop: 14,
    marginBottom: 8,
  },

  count: {
    color: colors.textMuted,
    fontSize: 14,
    marginBottom: 20,
  },

  error: {
    color: '#ef4444',
    fontSize: 14,
    marginBottom: 16,
  },

  addMembersButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.accent,
    borderRadius: 14,
    paddingVertical: 12,
    marginBottom: 20,
  },

  addMembersText: {
    color: colors.onAccent,
    fontSize: 15,
    fontWeight: '700',
  },

  editGroupButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingVertical: 12,
    marginBottom: 20,
  },

  editGroupText: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },

  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
    gap: 12,
  },

  memberText: {
    flex: 1,
  },

  memberActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },

  actionButton: {
    padding: 4,
  },

  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    marginTop: 14,
    marginBottom: 20,
  },

  groupHeaderText: {
    flex: 1,
  },

  groupName: {
    color: colors.text,
    fontSize: 24,
    fontWeight: '700',
  },

  groupMeta: {
    color: colors.textMuted,
    fontSize: 14,
    marginTop: 4,
  },

  editPhotoButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingVertical: 12,
    marginBottom: 20,
  },

  editPhotoText: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },

  memberName: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '600',
  },

  memberUsername: {
    color: colors.textMuted,
    fontSize: 13,
    marginTop: 2,
  },

  role: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },

  footer: {
    marginTop: 20,
  },

  leaveButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: '#ef4444',
    borderRadius: 14,
    paddingVertical: 14,
  },

  leaveButtonDisabled: {
    opacity: 0.6,
  },

  leaveText: {
    color: '#ef4444',
    fontSize: 15,
    fontWeight: '700',
  },
});
