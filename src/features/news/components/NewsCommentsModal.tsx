import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useRef } from 'react';

import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  type TextInputInstance,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Avatar from '@/components/ui/Avatar';
import { useKeyboardVisible } from '@/hooks/useKeyboardVisible';
import { useComments, MAX_COMMENT_LENGTH } from '@/features/news/hooks/useComments';
import { colors } from '@/theme/tokens';
import { formatRelativeTime } from '@/utils/format';
import type { Thread } from '@/features/news/hooks/useComments';
import type { PostComment } from '@/services/news.service';

const COUNTER_THRESHOLD = 200;

const REPLY_INDENT = 36;

function isMyComment(comment: PostComment, myId: string | null): boolean {
  return !!myId && comment.authorId === myId;
}

function authorName(comment: PostComment): string {
  return comment.authorDisplayName || comment.authorUsername || 'Utilisateur';
}

type Props = {
  postId: string | undefined;
  myId: string | null;
  visible: boolean;
  onClose: () => void;
  onCountChange?: (delta: number) => void;
};

export default function NewsCommentsModal({
  postId,
  myId,
  visible,
  onClose,
  onCountChange,
}: Props) {
  const {
    threads,
    loading,
    loadingMore,
    hasMore,
    error,
    submitting,
    postGone,
    text,
    sendError,
    replyingTo,
    setText,
    setReplyingTo,
    toggleExpanded,
    load,
    loadMore,
    submit,
    remove,
  } = useComments(postId, myId, onCountChange);

  const insets = useSafeAreaInsets();
  const keyboardVisible = useKeyboardVisible();
  const { height: screenHeight } = useWindowDimensions();
  const inputRef = useRef<TextInputInstance>(null);

  useEffect(() => {
    if (visible) {
      const timer = setTimeout(() => {
        inputRef.current?.focus();
      }, 300);
      return () => clearTimeout(timer);
    }
  }, [visible]);

  useEffect(() => {
    if (postGone) {
      Alert.alert(
        'Publication introuvable',
        'Ce contenu n\'est plus disponible.',
        [{ text: 'OK', onPress: onClose }]
      );
    }
  }, [postGone, onClose]);

  useEffect(() => {
    if (visible && postId) {
      void load();
    }
  }, [visible, postId, load]);

  const handleDelete = useCallback(
    (commentId: string) => {
      Alert.alert(
        'Supprimer le commentaire',
        'Cette action est irréversible.',
        [
          { text: 'Annuler', style: 'cancel' },
          {
            text: 'Supprimer',
            style: 'destructive',
            onPress: () => void remove(commentId).catch(() => undefined),
          },
        ]
      );
    },
    [remove]
  );

  const renderComment = useCallback(
    (item: PostComment, isReply = false, rootId?: string) => {
      const mine = isMyComment(item, myId);
      const displayName = authorName(item);
      const deleted = item.isDeleted;

      return (
        <View
          key={item.id}
          style={[
            styles.comment,
            isReply && { marginLeft: REPLY_INDENT },
          ]}
        >
          {!deleted && (
            <Avatar
              name={displayName}
              uri={item.authorAvatarUrl}
              size={36}
            />
          )}
          {deleted && <View style={styles.avatarPlaceholder} />}
          <View style={styles.commentBody}>
            {!deleted && (
              <View style={styles.commentMeta}>
                <Text style={styles.commentName} numberOfLines={1}>
                  {displayName}
                </Text>
                <Text style={styles.commentTime}>
                  {formatRelativeTime(item.createdAt)}
                </Text>
              </View>
            )}
            {deleted ? (
              <Text style={styles.deletedText}>Commentaire supprimé</Text>
            ) : (
              <Text style={styles.commentText}>{item.content}</Text>
            )}

            {!deleted && (
              <View style={styles.commentActions}>
                <Pressable
                  style={styles.replyButton}
                  onPress={() => setReplyingTo(item)}
                  hitSlop={6}
                  accessibilityLabel={`Répondre ${displayName}`}
              testID={`reply-button-${item.id}`}
                >
                  <Text style={styles.replyText}>Répondre</Text>
                </Pressable>
                {mine && (
                  <Pressable
                    style={styles.deleteButton}
                    onPress={() => handleDelete(item.id)}
                    hitSlop={6}
                    accessibilityLabel={`Supprimer le commentaire de ${displayName}`}
              testID={`delete-button-${item.id}`}
                  >
                    <Ionicons name="trash-outline" size={18} color={colors.textMuted} />
                  </Pressable>
                )}
              </View>
            )}
          </View>
        </View>
      );
    },
    [myId, setReplyingTo, handleDelete]
  );

  const renderThread = useCallback(
    ({ item }: { item: Thread }) => {
      const { root, replies, expanded } = item;
      const replyCount = replies.length;

      return (
        <View style={styles.thread}>
          {renderComment(root)}
          {replyCount > 0 && !expanded && (
            <Pressable
              style={styles.expandButton}
              onPress={() => toggleExpanded(root.id)}
              accessibilityLabel={`Voir ${replyCount} réponse${replyCount > 1 ? 's' : ''}`}
            >
              <Text style={styles.expandText}>
                Voir {replyCount} réponse{replyCount > 1 ? 's' : ''}
              </Text>
            </Pressable>
          )}
          {expanded && (
            <>
              {replies.map((reply) => renderComment(reply, true, root.id))}
              <Pressable
                style={styles.expandButton}
                onPress={() => toggleExpanded(root.id)}
                accessibilityLabel="Masquer les réponses"
              >
                <Text style={styles.expandText}>Masquer les réponses</Text>
              </Pressable>
            </>
          )}
        </View>
      );
    },
    [renderComment, toggleExpanded]
  );

  const remaining = MAX_COMMENT_LENGTH - text.length;
  const showCounter = remaining <= COUNTER_THRESHOLD && remaining >= 0;
  const trimmed = text.trim();
  const canSend = trimmed.length > 0 && !submitting;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent={Platform.OS === 'android'}
      navigationBarTranslucent={Platform.OS === 'android'}
    >
      <View style={styles.overlay}>
        <KeyboardAvoidingView
          style={styles.keyboardWrapper}
          behavior="padding"
          keyboardVerticalOffset={0}
        >
          <View
            style={[
              styles.sheet,
              {
                height: screenHeight * 0.9,
                paddingBottom:
                  (keyboardVisible ? 8 : Math.max(insets.bottom, 8)) + 8,
              },
            ]}
          >
            <View style={styles.header}>
              <Text style={styles.title}>Commentaires</Text>
              <Pressable
                onPress={onClose}
                accessibilityLabel="Fermer"
                hitSlop={8}
              >
                <Ionicons name="close" size={26} color={colors.text} />
              </Pressable>
            </View>

            <View style={styles.listContainer}>
              {loading && threads.length === 0 && (
                <ActivityIndicator
                  color={colors.accent}
                  size="large"
                  style={styles.loader}
                />
              )}

              {!loading && error && threads.length === 0 && (
                <View style={styles.center}>
                  <Text style={styles.errorText}>{error}</Text>
                  <Pressable
                    style={styles.retryButton}
                    onPress={() => void load()}
                  >
                    <Text style={styles.retryText}>Réessayer</Text>
                  </Pressable>
                </View>
              )}

              {!loading && !error && threads.length === 0 && (
                <View style={styles.center}>
                  <Text style={styles.emptyText}>
                    Aucun commentaire. Sois le premier !
                  </Text>
                </View>
              )}

              <FlatList
                data={threads}
                keyExtractor={(item) => item.root.id}
                renderItem={renderThread}
                contentContainerStyle={styles.list}
                onEndReached={() => void loadMore()}
                onEndReachedThreshold={0.5}
                ListFooterComponent={
                  loadingMore ? (
                    <ActivityIndicator
                      color={colors.accent}
                      size="small"
                      style={styles.footerLoader}
                    />
                  ) : hasMore && threads.length > 0 ? (
                    <Pressable
                      style={styles.loadMore}
                      onPress={() => void loadMore()}
                    >
                      <Text style={styles.loadMoreText}>Voir plus</Text>
                    </Pressable>
                  ) : undefined
                }
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
              />
            </View>

            {!!sendError && (
              <Text style={styles.sendError}>{sendError}</Text>
            )}

            {replyingTo && (
              <View style={styles.replyBanner}>
                <Text style={styles.replyBannerText} numberOfLines={1}>
                  Réponse à {authorName(replyingTo)}
                </Text>
                <Pressable
                  onPress={() => setReplyingTo(null)}
                  hitSlop={8}
                  accessibilityLabel="Annuler la réponse"
                >
                  <Ionicons name="close" size={18} color={colors.textMuted} />
                </Pressable>
              </View>
            )}

            {showCounter && (
              <Text
                style={[
                  styles.counter,
                  remaining <= 50 && styles.counterWarning,
                ]}
              >
                {remaining}
              </Text>
            )}

            <View style={styles.inputBar}>
              <TextInput
                ref={inputRef}
                style={styles.input}
                placeholder={
                  replyingTo
                    ? `Réponse à ${authorName(replyingTo)}...`
                    : 'Ajouter un commentaire...'
                }
                placeholderTextColor={colors.textMuted}
                value={text}
                onChangeText={setText}
                multiline
                maxLength={MAX_COMMENT_LENGTH}
                textAlignVertical="center"
                editable={!submitting}
                testID="comment-input"
                accessibilityLabel="Votre commentaire"
              />
              <Pressable
                style={[
                  styles.sendButton,
                  !canSend && styles.sendButtonDisabled,
                ]}
                onPress={() => void submit()}
                disabled={!canSend}
                accessibilityLabel="Envoyer"
              >
                {submitting ? (
                  <ActivityIndicator color={colors.onAccent} size="small" />
                ) : (
                  <Ionicons name="send" size={18} color={colors.onAccent} />
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  keyboardWrapper: {
    width: '100%',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.background,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.border,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  title: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '700',
  },
  listContainer: {
    flex: 1,
  },
  loader: {
    marginVertical: 40,
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
    paddingHorizontal: 20,
  },
  emptyText: {
    color: colors.textSecondary,
    fontSize: 15,
    textAlign: 'center',
  },
  errorText: {
    color: colors.accent,
    fontSize: 15,
    textAlign: 'center',
    marginBottom: 14,
  },
  retryButton: {
    backgroundColor: colors.accent,
    borderRadius: 12,
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  retryText: {
    color: colors.onAccent,
    fontSize: 14,
    fontWeight: '700',
  },
  list: {
    paddingBottom: 8,
  },
  thread: {
    marginBottom: 8,
  },
  comment: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  avatarPlaceholder: {
    width: 36,
    height: 36,
  },
  commentBody: {
    flex: 1,
    marginLeft: 12,
  },
  commentMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  commentName: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '600',
    maxWidth: '70%',
  },
  commentTime: {
    color: colors.textMuted,
    fontSize: 12,
  },
  commentText: {
    color: colors.textBody,
    fontSize: 14,
    lineHeight: 20,
  },
  deletedText: {
    color: colors.textMuted,
    fontSize: 14,
    fontStyle: 'italic',
    lineHeight: 20,
  },
  commentActions: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
    gap: 16,
  },
  replyButton: {
    paddingVertical: 2,
  },
  replyText: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: '600',
  },
  deleteButton: {
    padding: 4,
  },
  expandButton: {
    marginLeft: REPLY_INDENT,
    paddingVertical: 6,
  },
  expandText: {
    color: colors.accent,
    fontSize: 13,
    fontWeight: '600',
  },
  footerLoader: {
    marginVertical: 16,
  },
  loadMore: {
    alignItems: 'center',
    paddingVertical: 12,
  },
  loadMoreText: {
    color: colors.accent,
    fontSize: 14,
    fontWeight: '600',
  },
  sendError: {
    color: colors.accent,
    fontSize: 13,
    marginBottom: 10,
  },
  replyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 10,
  },
  replyBannerText: {
    color: colors.textSecondary,
    fontSize: 13,
    flex: 1,
    marginRight: 8,
  },
  counter: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '600',
    alignSelf: 'flex-end',
    marginBottom: 4,
    marginRight: 4,
  },
  counterWarning: {
    color: colors.accent,
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 24,
    paddingHorizontal: 14,
    minHeight: 44,
    maxHeight: 100,
  },
  input: {
    flex: 1,
    color: colors.text,
    fontSize: 15,
    lineHeight: 20,
    minHeight: 44,
    maxHeight: 92,
    paddingVertical: 10,
  },
  sendButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 10,
  },
  sendButtonDisabled: {
    backgroundColor: colors.textMuted,
  },
});
