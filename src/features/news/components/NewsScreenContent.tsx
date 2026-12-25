import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import AppHeader from '@/components/layout/AppHeader';
import { useMyProfile } from '@/hooks/useMyProfile';
import NewsComposer from '@/features/news/components/NewsComposer';
import NewsCommentsModal from '@/features/news/components/NewsCommentsModal';
import NewsPostCard from '@/features/news/components/NewsPostCard';
import { useCreatePost } from '@/features/news/hooks/useCreatePost';
import { useNewsFeed } from '@/features/news/hooks/useNewsFeed';
import { colors } from '@/theme/tokens';

export function NewsScreenContent(): React.JSX.Element {
  const router = useRouter();
  const profile = useMyProfile();
  const myId = profile?.id ?? null;

  const {
    posts,
    loading,
    refreshing,
    loadingMore,
    error,
    load,
    refresh,
    loadMore,
    softRefresh,
    optimisticLike,
    removePost,
    updateCommentCount,
  } = useNewsFeed();

  const composer = useCreatePost(
    useCallback(async () => {
      await refresh();
    }, [refresh])
  );

  const [toast, setToast] = useState('');
  const [activePostId, setActivePostId] = useState<string | null>(null);

  const activePost = activePostId
    ? posts.find((post) => post.id === activePostId) ?? null
    : null;

  useFocusEffect(
    useCallback(() => {
      if (posts.length === 0) {
        void load().catch(() => undefined);
      } else {
        void softRefresh();
      }
    }, [load, posts.length, softRefresh])
  );

  useEffect(() => {
    if (!toast) return;

    const timer = setTimeout(() => setToast(''), 2500);
    return () => clearTimeout(timer);
  }, [toast]);

  async function handleLike(postId: string) {
    try {
      await optimisticLike(postId);
    } catch {
      // L'erreur est affichée au niveau de la carte.
    }
  }

  async function handleDelete(postId: string) {
    try {
      await removePost(postId);
    } catch {
      // L'erreur est affichée au niveau de la carte.
    }
  }

  function handlePickImage(source: 'library' | 'camera') {
    void composer
      .pickImage(source, (message) => setToast(message))
      .catch(() => undefined);
  }

  function handleOpenComments(postId: string) {
    setActivePostId(postId);
  }

  function handleCountChange(delta: number) {
    if (activePostId) {
      updateCommentCount(activePostId, delta);
    }
  }

  return (
    <View style={styles.container}>
      <AppHeader />

      <View style={styles.headerRow}>
        <Pressable
          style={styles.backButton}
          onPress={() => router.navigate('/(app)/(tabs)/chats')}
          accessibilityLabel="Retour aux conversations"
          hitSlop={8}
        >
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </Pressable>
        <Text style={styles.title}>Fil d&apos;actualité</Text>
      </View>

      <NewsComposer
        content={composer.content}
        image={composer.image}
        submitting={composer.submitting}
        error={composer.error}
        onChangeText={composer.setContent}
        onPickImage={handlePickImage}
        onRemoveImage={composer.removeImage}
        onSubmit={() => {
          void composer.submit();
        }}
      />

      {loading ? (
        <ActivityIndicator color={colors.accent} size="large" style={styles.loader} />
      ) : (
        <FlatList
          data={posts}
          keyExtractor={(item) => item.id}
          testID="news-feed-list"
          initialNumToRender={25}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={
            posts.length === 0 ? styles.emptyContainer : undefined
          }
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                void refresh();
              }}
              tintColor={colors.accent}
            />
          }
          ListFooterComponent={
            loadingMore ? (
              <ActivityIndicator color={colors.accent} size="small" style={styles.footerLoader} />
            ) : undefined
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>
                {error || 'Aucune publication pour le moment.'}
              </Text>
              {error && (
                <Pressable
                  style={styles.retryButton}
                  onPress={() => {
                    void load();
                  }}
                >
                  <Text style={styles.retryText}>Réessayer</Text>
                </Pressable>
              )}
            </View>
          }
          onEndReached={() => {
            void loadMore();
          }}
          onEndReachedThreshold={0.5}
          renderItem={({ item }) => (
            <NewsPostCard
              post={item}
              myId={myId}
              onLike={async () => {
                await handleLike(item.id);
              }}
              onDelete={async () => {
                await handleDelete(item.id);
              }}
              onOpenComments={() => handleOpenComments(item.id)}
              disabled={composer.submitting}
            />
          )}
        />
      )}

      <NewsCommentsModal
        postId={activePostId ?? undefined}
        postAuthorId={activePost?.authorId}
        myId={myId}
        visible={activePostId !== null}
        onClose={() => setActivePostId(null)}
        onCountChange={handleCountChange}
      />

      {!!toast && (
        <View style={styles.toast} pointerEvents="none">
          <Text style={styles.toastText}>{toast}</Text>
        </View>
      )}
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
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 14,
    marginBottom: 14,
    gap: 10,
  },
  backButton: {
    padding: 4,
  },
  title: {
    color: colors.text,
    fontSize: 26,
    fontWeight: '700',
  },
  loader: {
    marginTop: 40,
  },
  footerLoader: {
    marginVertical: 16,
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
  retryButton: {
    marginTop: 14,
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
  toast: {
    position: 'absolute',
    bottom: 40,
    left: 20,
    right: 20,
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  toastText: {
    color: colors.text,
    fontSize: 14,
    textAlign: 'center',
  },
});
