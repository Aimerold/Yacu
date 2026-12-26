import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useRef, useState } from 'react';

import Avatar from '@/components/ui/Avatar';
import type { Thread } from '@/features/news/hooks/useComments';
import { MAX_COMMENT_LENGTH, useComments } from '@/features/news/hooks/useComments';
import type { PostComment } from '@/services/news.service';
import { getNewsErrorMessage, reportComment } from '@/services/news.service';
import { colors } from '@/theme/tokens';
import { formatRelativeTime } from '@/utils/format';
import ReportReasonSheet from '@/features/news/components/ReportReasonSheet';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Keyboard,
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

const COUNTER_THRESHOLD = 200;

const REPLY_INDENT = 36;

function isMyComment(comment: PostComment, myId: string | null): boolean {
  return !!myId && comment.authorId === myId;
}

function authorName(comment: PostComment): string {
  return comment.authorDisplayName || comment.authorUsername || 'User';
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
    reset,
  } = useComments(postId, myId, onCountChange);

  const insets = useSafeAreaInsets();
  const { height: screenHeight } = useWindowDimensions();
  const inputRef = useRef<TextInputInstance>(null);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<PostComment | null>(null);
  const [reporting, setReporting] = useState(false);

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
    reset();
  }, [visible, postId, reset]);

  useEffect(() => {
    if (visible && postId) {
      void load();
    }
  }, [visible, postId, load]);

  useEffect(() => {
    const showSubscription = Keyboard.addListener('keyboardDidShow', () => {
      setKeyboardOpen(true);
    });
    const hideSubscription = Keyboard.addListener('keyboardDidHide', () => {
      setKeyboardOpen(false);
    });

    return () => {
      showSubscription.remove();
      hideSubscription.remove();
    };
  }, []);

  const handleReply = useCallback(
    (comment: PostComment) => {
      setReplyingTo(comment);
      inputRef.current?.focus();
    },
    [setReplyingTo]
  );

  const handleDelete = useCallback(
    (commentId: string) => {
      Alert.alert(
        'Delete comment',
        'This action cannot be undone.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: () => void remove(commentId),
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
              <Text style={styles.deletedText}>Comment deleted</Text>
            ) : (
              <Text style={styles.commentText}>{item.content}</Text>
            )}

            {!deleted && (
              <View style={styles.commentActions}>
                <Pressable
                  style={styles.replyButton}
                  onPress={() => handleReply(item)}
                  hitSlop={6}
                  accessibilityLabel={`Reply to ${displayName}`}
                  testID={`reply-button-${item.id}`}
                >
                  <Text style={styles.replyText}>Reply</Text>
                </Pressable>
                {!mine && (
                  <Pressable
                    style={styles.reportButton}
                    onPress={() => setReportTarget(item)}
                    hitSlop={6}
                    accessibilityLabel={`Report ${displayName}'s comment`}
                    testID={`report-button-${item.id}`}
                  >
                    <Ionicons name="flag-outline" size={18} color={colors.textMuted} />
                  </Pressable>
                )}
                {mine && (
                  <Pressable
                    style={styles.deleteButton}
                    onPress={() => handleDelete(item.id)}
                    hitSlop={6}
                    accessibilityLabel={`Delete ${displayName}'s comment`}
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
    [myId, handleReply, handleDelete]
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
              accessibilityLabel={`View ${replyCount} ${replyCount === 1 ? 'reply' : 'replies'}`}
            >
              <Text style={styles.expandText}>
                View {replyCount} {replyCount > 1 ? 'replies' : 'reply'}
              </Text>
            </Pressable>
          )}
          {expanded && (
            <>
              {replies.map((reply) => renderComment(reply, true, root.id))}
              <Pressable
                style={styles.expandButton}
                onPress={() => toggleExpanded(root.id)}
                accessibilityLabel="Hide replies"
              >
                <Text style={styles.expandText}>Hide replies</Text>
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

  const isAndroid = Platform.OS === 'android';

  const sheetPaddingBottom =
    (keyboardOpen ? 8 : Math.max(insets.bottom, 8)) + 8;

  const sheetContent = (
    <>
      <View style={styles.header}>
        <Text style={styles.title}>Comments</Text>
        <Pressable
          onPress={onClose}
          accessibilityLabel="Close"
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
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          </View>
        )}

        {!loading && !error && threads.length === 0 && (
          <View style={styles.center}>
            <Text style={styles.emptyText}>
              No comments. Be the first!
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
                <Text style={styles.loadMoreText}>View more</Text>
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
            Replying to {authorName(replyingTo)}
          </Text>
          <Pressable
            onPress={() => setReplyingTo(null)}
            hitSlop={8}
            accessibilityLabel="Cancel reply"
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
              ? `Reply to ${authorName(replyingTo)}...`
              : 'Add a comment...'
          }
          placeholderTextColor={colors.textSecondary}
          value={text}
          onChangeText={setText}
          multiline
          maxLength={MAX_COMMENT_LENGTH}
          textAlignVertical="center"
          editable={!submitting}
          testID="comment-input"
          accessibilityLabel="Your comment"
        />
        <Pressable
          style={[
            styles.sendButton,
            !canSend && styles.sendButtonDisabled,
          ]}
          onPress={() => void submit()}
          disabled={!canSend}
          accessibilityLabel="Send"
        >
          {submitting ? (
            <ActivityIndicator color={colors.onAccent} size="small" />
          ) : (
            <Ionicons name="send" size={18} color={colors.onAccent} />
          )}
        </Pressable>
      </View>
    </>
  );

  const containerStyle = {
    flex: 1,
    justifyContent: 'flex-end' as const,
    paddingTop: insets.top + 8,
  };

  const sheetElement = (
    <View
      testID="comments-sheet"
      style={[
        styles.sheet,
        {
          height: screenHeight * 0.9,
          maxHeight: '100%',
          paddingBottom: sheetPaddingBottom,
        },
      ]}
    >
      {sheetContent}
    </View>
  );

  const handleReport = useCallback(
    async (reason: string) => {
      if (!reportTarget || reporting) return;

      setReporting(true);
      try {
        await reportComment(reportTarget.id, reason);
        setReportTarget(null);
        Alert.alert('Report sent', 'Thanks for letting us know.');
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Unable to send the report. Try again.';

        if (message.includes('This comment is no longer available.')) {
          setReportTarget(null);
          void load();
          return;
        }

        const translated = getNewsErrorMessage(error);
        throw new Error(
          translated || 'Unable to send the report. Try again.'
        );
      } finally {
        setReporting(false);
      }
    },
    [reportTarget, reporting, load]
  );

  return (
    <>
      <Modal
        visible={visible}
        transparent
        animationType="slide"
        onRequestClose={onClose}
        statusBarTranslucent={isAndroid}
        navigationBarTranslucent={isAndroid}
      >
      {/* KNOWN ISSUE (Android): the input bar sits too high above the keyboard. Investigated, not fixed yet. Do not enable NEWS_ENABLED for users before resolving. */}
      <View style={styles.overlay}>
        <KeyboardAvoidingView
          testID="comments-container"
          behavior="padding"
          keyboardVerticalOffset={0}
          style={containerStyle}
        >
          {sheetElement}
        </KeyboardAvoidingView>
      </View>
      </Modal>

      <ReportReasonSheet
        visible={reportTarget !== null}
        title={
          reportTarget
            ? `Report @${reportTarget.authorUsername ?? 'user'}`
            : 'Report comment'
        }
        onClose={() => {
          if (!reporting) {
            setReportTarget(null);
          }
        }}
        onSubmit={handleReport}
      />
    </>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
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
    gap: 12,
  },
  replyButton: {
    paddingVertical: 2,
  },
  replyText: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: '600',
  },
  reportButton: {
    padding: 4,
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
    borderWidth: 1,
    borderColor: colors.border,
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
