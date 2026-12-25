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
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Avatar from '@/components/ui/Avatar';
import { useKeyboardVisible } from '@/hooks/useKeyboardVisible';
import { useComments, MAX_COMMENT_LENGTH } from '@/features/news/hooks/useComments';
import { colors } from '@/theme/tokens';
import { formatRelativeTime } from '@/utils/format';
import type { PostComment } from '@/services/news.service';

const COUNTER_THRESHOLD = 200;

type Props = {
  postId: string | undefined;
  postAuthorId: string | undefined;
  myId: string | null;
  visible: boolean;
  onClose: () => void;
  onCountChange?: (delta: number) => void;
};

export default function NewsCommentsModal({
  postId,
  postAuthorId,
  myId,
  visible,
  onClose,
  onCountChange,
}: Props) {
  const {
    comments,
    loading,
    loadingMore,
    hasMore,
    error,
    submitting,
    postGone,
    text,
    sendError,
    setText,
    load,
    loadMore,
    submit,
    remove,
  } = useComments(postId, onCountChange);

  const insets = useSafeAreaInsets();
  const keyboardVisible = useKeyboardVisible();
  const inputRef = useRef<TextInput>(null);

  useEffect(() => {
    if (visible) {
      const timer = setTimeout(() => {
        (inputRef.current as unknown as { focus?: () => void })?.focus?.();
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

  const renderItem = useCallback(
    ({ item }: { item: PostComment }) => {
      const isMine = item.authorId === myId;
      const canDelete = isMine || postAuthorId === myId;
      const displayName = item.authorDisplayName || item.authorUsername;

      return (
        <View style={styles.comment}>
          <Avatar
            name={displayName || 'Utilisateur'}
            uri={item.authorAvatarUrl}
            size={36}
          />
          <View style={styles.commentBody}>
            <View style={styles.commentMeta}>
              <Text style={styles.commentName} numberOfLines={1}>
                {displayName}
              </Text>
              <Text style={styles.commentTime}>
                {formatRelativeTime(item.createdAt)}
              </Text>
            </View>
            <Text style={styles.commentText}>{item.content}</Text>
          </View>
          {canDelete && (
            <Pressable
              style={styles.deleteButton}
              onPress={() => handleDelete(item.id)}
              accessibilityLabel={`Supprimer le commentaire de ${displayName}`}
            >
              <Ionicons name="trash-outline" size={18} color={colors.textMuted} />
            </Pressable>
          )}
        </View>
      );
    },
    [myId, postAuthorId, handleDelete]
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

            {loading && comments.length === 0 && (
              <ActivityIndicator
                color={colors.accent}
                size="large"
                style={styles.loader}
              />
            )}

            {!loading && error && comments.length === 0 && (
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

            {!loading && !error && comments.length === 0 && (
              <View style={styles.center}>
                <Text style={styles.emptyText}>
                  Aucun commentaire. Sois le premier !
                </Text>
              </View>
            )}

            <FlatList
              data={comments}
              keyExtractor={(item) => item.id}
              renderItem={renderItem}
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
                ) : hasMore && comments.length > 0 ? (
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

            {!!sendError && (
              <Text style={styles.sendError}>{sendError}</Text>
            )}

            <View style={styles.inputRow}>
              <TextInput
                style={styles.input}
                placeholder="Ajouter un commentaire..."
                placeholderTextColor={colors.textMuted}
                value={text}
                onChangeText={setText}
                multiline
                maxLength={MAX_COMMENT_LENGTH}
                textAlignVertical="top"
                editable={!submitting}
                testID="comment-input"
                accessibilityLabel="Votre commentaire"
              />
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
                  <Ionicons name="send" size={20} color={colors.onAccent} />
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
    maxHeight: '90%',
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
  comment: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 16,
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
  deleteButton: {
    padding: 6,
    marginLeft: 4,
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
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 8,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 120,
    color: colors.text,
    fontSize: 15,
    lineHeight: 21,
    paddingTop: 8,
    paddingBottom: 8,
  },
  counter: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: '600',
  },
  counterWarning: {
    color: colors.accent,
  },
  sendButton: {
    backgroundColor: colors.accent,
    borderRadius: 12,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButtonDisabled: {
    opacity: 0.4,
  },
});
