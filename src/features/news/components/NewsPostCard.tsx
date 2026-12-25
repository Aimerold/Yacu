import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Avatar from '@/components/ui/Avatar';
import { colors } from '@/theme/tokens';
import { formatRelativeTime } from '@/utils/format';
import type { FeedPost } from '@/services/news.service';
import { reportPost } from '@/services/news.service';

const REPORT_REASONS = [
  { value: 'inappropriate', label: 'Contenu inapproprié' },
  { value: 'harassment', label: 'Harcèlement ou menaces' },
  { value: 'spam', label: 'Spam ou publicité' },
  { value: 'impersonation', label: "Usurpation d'identité" },
];

type Props = {
  post: FeedPost;
  myId: string | null;
  onLike: () => Promise<void>;
  onDelete: () => Promise<void>;
  onOpenComments?: () => void;
  disabled?: boolean;
};

export default function NewsPostCard({
  post,
  myId,
  onLike,
  onDelete,
  onOpenComments,
  disabled = false,
}: Props) {
  const [reportVisible, setReportVisible] = useState(false);
  const [reportReason, setReportReason] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const [notice, setNotice] = useState('');
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isMine = post.authorId === myId;
  const displayName = post.authorDisplayName || post.authorUsername;
  const liked = post.reactedByMe;

  function handleMenuPress() {
    if (isMine) {
      Alert.alert(
        'Supprimer la publication',
        'Cette action est irréversible.',
        [
          { text: 'Annuler', style: 'cancel' },
          {
            text: 'Supprimer',
            style: 'destructive',
            onPress: () =>
              void onDelete().catch((error: unknown) => {
                const message =
                  error instanceof Error
                    ? error.message
                    : 'Impossible de supprimer la publication. Réessaie.';
                showNotice(message);
              }),
          },
        ]
      );
    } else {
      setReportVisible(true);
    }
  }

  async function handleReport() {
    if (!reportReason || reporting) return;

    setReporting(true);
    try {
      await reportPost(post.id, reportReason);
      setReportVisible(false);
      setReportReason(null);
      showNotice('Signalement envoyé.');
    } catch {
      showNotice('Impossible d\'envoyer le signalement. Réessaie.');
    } finally {
      setReporting(false);
    }
  }

  function clearNoticeTimer() {
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
  }

  function showNotice(message: string) {
    clearNoticeTimer();
    setNotice(message);
    noticeTimerRef.current = setTimeout(() => {
      setNotice((current) => (current === message ? '' : current));
    }, 3500);
  }

  useEffect(() => {
    return () => clearNoticeTimer();
  }, []);

  function handleLikePress() {
    void onLike().catch((error: unknown) => {
      showNotice(
        error instanceof Error
          ? error.message
          : "Impossible de mettre à jour le J'aime. Réessaie."
      );
    });
  }

  return (
    <>
      <View style={styles.card} testID={`post-${post.id}`}>
        <View style={styles.header}>
          <Avatar
            name={displayName || 'Utilisateur'}
            uri={post.authorAvatarUrl}
            size={44}
          />
          <View style={styles.headerText}>
            <Text style={styles.name} numberOfLines={1}>
              {displayName}
            </Text>
            <Text style={styles.time}>{formatRelativeTime(post.createdAt)}</Text>
          </View>
          <Pressable
            style={styles.menuButton}
            onPress={handleMenuPress}
            disabled={disabled || reporting}
            accessibilityLabel={isMine ? 'Supprimer' : 'Signaler'}
          >
            <Ionicons name="ellipsis-horizontal" size={20} color={colors.textMuted} />
          </Pressable>
        </View>

        {post.content.length > 0 && (
          <Text style={styles.content}>{post.content}</Text>
        )}

        {post.imageUrl && <PostImage key={post.imageUrl} uri={post.imageUrl} />}

        <View style={styles.actions}>
          <Pressable
            style={styles.likeButton}
            onPress={handleLikePress}
            disabled={disabled}
            accessibilityLabel={liked ? "Je n'aime plus" : "J'aime"}
          >
            <Ionicons
              name={liked ? 'heart' : 'heart-outline'}
              size={20}
              color={liked ? colors.accent : colors.textMuted}
            />
            <Text style={[styles.likeCount, liked && styles.likeCountActive]}>
              {post.reactionCount}
            </Text>
          </Pressable>

          <Pressable
            style={styles.commentButton}
            onPress={() => onOpenComments?.()}
            disabled={disabled}
            accessibilityLabel="Ouvrir les commentaires"
          >
            <Ionicons name="chatbubble-outline" size={18} color={colors.textMuted} />
            <Text style={styles.commentCount}>{post.commentCount}</Text>
          </Pressable>
        </View>

        {!!notice && <Text style={styles.notice}>{notice}</Text>}
      </View>

      <Modal
        visible={reportVisible}
        transparent
        animationType="slide"
        onRequestClose={() => {
          if (!reporting) {
            setReportVisible(false);
            setReportReason(null);
          }
        }}
      >
        <View style={styles.overlay}>
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>Signaler @{post.authorUsername}</Text>
            <Text style={styles.sheetSubtitle}>Quel est le problème ?</Text>

            {REPORT_REASONS.map((item) => {
              const selected = reportReason === item.value;
              return (
                <Pressable
                  key={item.value}
                  style={[styles.option, selected && styles.optionSelected]}
                  onPress={() => setReportReason(item.value)}
                >
                  <Text
                    style={[styles.optionText, selected && styles.optionTextSelected]}
                  >
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}

            <View style={styles.sheetActions}>
              <Pressable
                style={[styles.sheetButton, styles.cancelButton]}
                onPress={() => {
                  setReportVisible(false);
                  setReportReason(null);
                }}
                disabled={reporting}
              >
                <Text style={styles.cancelText}>Annuler</Text>
              </Pressable>

              <Pressable
                style={[
                  styles.sheetButton,
                  styles.submitButton,
                  (!reportReason || reporting) && styles.submitButtonDisabled,
                ]}
                onPress={() => void handleReport()}
                disabled={!reportReason || reporting}
              >
                {reporting ? (
                  <ActivityIndicator color={colors.onAccent} />
                ) : (
                  <Text style={styles.submitText}>Envoyer</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

type PostImageProps = {
  uri: string;
};

function PostImage({ uri }: PostImageProps) {
  const [dims, setDims] = useState<{ width: number; height: number } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [containerWidth, setContainerWidth] = useState(0);

  const height = useMemo(() => {
    if (!loaded || !dims || containerWidth === 0) return null;
    const ratio = dims.height / dims.width;
    return Math.min(containerWidth * ratio, 480);
  }, [dims, loaded, containerWidth]);

  if (failed) {
    return (
      <View style={styles.imagePlaceholder}>
        <Text style={styles.imagePlaceholderText}>Image indisponible</Text>
      </View>
    );
  }

  return (
    <View
      style={styles.imageContainer}
      onLayout={(e) => setContainerWidth(e.nativeEvent.layout.width)}
    >
      <Image
        source={{ uri }}
        style={[
          styles.image,
          height == null ? styles.imageLoading : { height },
        ]}
        resizeMode="contain"
        onLoad={(e) => {
          setDims({
            width: e.nativeEvent.source.width,
            height: e.nativeEvent.source.height,
          });
          setLoaded(true);
        }}
        onError={() => setFailed(true)}
        accessibilityLabel="Photo de la publication"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 14,
    marginBottom: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  headerText: {
    flex: 1,
    marginLeft: 12,
  },
  name: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '600',
  },
  time: {
    color: colors.textMuted,
    fontSize: 12,
    marginTop: 2,
  },
  menuButton: {
    padding: 6,
    marginLeft: 4,
  },
  content: {
    color: colors.textBody,
    fontSize: 15,
    lineHeight: 21,
    marginBottom: 10,
  },
  imageContainer: {
    width: '100%',
    marginBottom: 10,
  },
  image: {
    width: '100%',
    borderRadius: 12,
    backgroundColor: colors.border,
  },
  imageLoading: {
    aspectRatio: 1,
  },
  imagePlaceholder: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 12,
    backgroundColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  imagePlaceholderText: {
    color: colors.textSecondary,
    fontSize: 13,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
    marginTop: 4,
  },
  likeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
  },
  likeCount: {
    color: colors.textMuted,
    fontSize: 14,
    fontWeight: '600',
  },
  likeCountActive: {
    color: colors.accent,
  },
  commentButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  commentCount: {
    color: colors.textMuted,
    fontSize: 14,
    fontWeight: '600',
  },
  notice: {
    color: colors.accent,
    fontSize: 13,
    marginTop: 8,
  },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  sheet: {
    maxHeight: '85%',
    backgroundColor: colors.background,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 22,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sheetTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '700',
  },
  sheetSubtitle: {
    color: colors.textSecondary,
    marginTop: 6,
    marginBottom: 16,
  },
  option: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    marginBottom: 10,
  },
  optionSelected: {
    borderColor: colors.accent,
  },
  optionText: {
    color: colors.text,
    fontSize: 15,
  },
  optionTextSelected: {
    color: colors.accent,
    fontWeight: '600',
  },
  sheetActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 18,
  },
  sheetButton: {
    flex: 1,
    alignItems: 'center',
    borderRadius: 12,
    paddingVertical: 14,
  },
  cancelButton: {
    backgroundColor: colors.border,
  },
  cancelText: {
    color: colors.text,
    fontWeight: '600',
  },
  submitButton: {
    backgroundColor: colors.accent,
  },
  submitButtonDisabled: {
    opacity: 0.4,
  },
  submitText: {
    color: colors.onAccent,
    fontWeight: '700',
  },
});
