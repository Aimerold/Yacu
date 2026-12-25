import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FeedPost } from '@/services/news.service';
import {
  deletePost,
  getFeed,
  getNewsErrorMessage,
  toggleReaction,
} from '@/services/news.service';

const PAGE_SIZE = 20;

type UseNewsFeedResult = {
  posts: FeedPost[];
  loading: boolean;
  refreshing: boolean;
  loadingMore: boolean;
  error: string;
  hasMore: boolean;
  load: () => Promise<void>;
  refresh: () => Promise<void>;
  loadMore: () => Promise<void>;
  softRefresh: () => Promise<void>;
  optimisticLike: (postId: string) => Promise<void>;
  removePost: (postId: string) => Promise<void>;
  updateCommentCount: (postId: string, delta: number) => void;
};

function mergePosts(previous: FeedPost[], next: FeedPost[]): FeedPost[] {
  const seen = new Set<string>();
  const result: FeedPost[] = [];

  for (const post of previous) {
    if (!seen.has(post.id)) {
      seen.add(post.id);
      result.push(post);
    }
  }

  for (const post of next) {
    if (!seen.has(post.id)) {
      seen.add(post.id);
      result.push(post);
    }
  }

  return result;
}

/** Hook de chargement du fil d'actualité avec refresh et pagination infinie. */
export function useNewsFeed(): UseNewsFeedResult {
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [hasMore, setHasMore] = useState(true);
  const busyRef = useRef(false);
  const lastLoadAtRef = useRef<number | null>(null);
  const postsRef = useRef(posts);
  const togglingRef = useRef(new Set<string>());

  useEffect(() => {
    postsRef.current = posts;
  });

  const fetchPage = useCallback(async (isRefresh: boolean, merge = false) => {
    if (busyRef.current) return;
    busyRef.current = true;

    if (isRefresh) {
      setRefreshing(true);
    } else if (postsRef.current.length > 0) {
      setLoadingMore(true);
    } else {
      setLoading(true);
    }

    setError('');

    try {
      const before = isRefresh ? undefined : postsRef.current[postsRef.current.length - 1]?.createdAt;
      const page = await getFeed(PAGE_SIZE, before);

      if (isRefresh && merge) {
        setPosts((previous) => mergePosts(page, previous));
        setHasMore(page.length === PAGE_SIZE);
      } else if (isRefresh) {
        setPosts(page);
        setHasMore(page.length === PAGE_SIZE);
      } else {
        setPosts((previous) => mergePosts(previous, page));
        setHasMore(page.length === PAGE_SIZE);
      }

      lastLoadAtRef.current = Date.now();
    } catch (e) {
      if (!merge) {
        setError(getNewsErrorMessage(e));
      }
      throw e;
    } finally {
      setLoading(false);
      setRefreshing(false);
      setLoadingMore(false);
      busyRef.current = false;
    }
  }, []);

  const load = useCallback(async () => {
    if (busyRef.current) return;

    setPosts([]);
    setHasMore(true);
    await fetchPage(true);
  }, [fetchPage]);

  const refresh = useCallback(async () => {
    await fetchPage(true);
  }, [fetchPage]);

  const softRefresh = useCallback(async () => {
    const lastLoadAt = lastLoadAtRef.current;
    const shouldRefresh = lastLoadAt === null || Date.now() - lastLoadAt > 60_000;
    if (!shouldRefresh || busyRef.current) return;

    try {
      await fetchPage(true, true);
    } catch {
      // keep displayed list, only the transient error is shown
    }
  }, [fetchPage]);

  const loadMore = useCallback(async () => {
    if (busyRef.current || !hasMore) return;
    await fetchPage(false);
  }, [fetchPage, hasMore]);

  const optimisticLike = useCallback(async (postId: string) => {
    if (togglingRef.current.has(postId)) return;

    const previous = postsRef.current.find((post) => post.id === postId);
    if (!previous) return;

    togglingRef.current.add(postId);

    const optimistic: FeedPost = {
      ...previous,
      reactionCount: previous.reactedByMe
        ? Math.max(0, previous.reactionCount - 1)
        : previous.reactionCount + 1,
      reactedByMe: !previous.reactedByMe,
    };

    setPosts((current) =>
      current.map((post) => (post.id === postId ? optimistic : post))
    );

    try {
      const result = await toggleReaction(postId);

      const finalReacted = Boolean(result);
      const finalCount =
        previous.reactedByMe === finalReacted
          ? previous.reactionCount
          : finalReacted
            ? previous.reactionCount + 1
            : Math.max(0, previous.reactionCount - 1);

      setPosts((current) =>
        current.map((post) =>
          post.id === postId
            ? {
                ...post,
                reactionCount: finalCount,
                reactedByMe: finalReacted,
              }
            : post
        )
      );
    } catch {
      setPosts((current) =>
        current.map((post) => (post.id === postId ? previous : post))
      );
      throw new Error("Impossible de mettre à jour le J'aime. Réessaie.");
    } finally {
      togglingRef.current.delete(postId);
    }
  }, []);

  const removePost = useCallback(async (postId: string) => {
    const postsSnapshot = postsRef.current;
    const removedIndex = postsSnapshot.findIndex((post) => post.id === postId);
    const removed = postsSnapshot[removedIndex];

    setPosts((current) => current.filter((post) => post.id !== postId));

    try {
      await deletePost(postId);
    } catch {
      if (removed) {
        setPosts((current) => {
          const restored = [...current];
          restored.splice(
            Math.min(removedIndex, restored.length),
            0,
            removed
          );
          return restored;
        });
      }
      throw new Error('Impossible de supprimer la publication. Réessaie.');
    }
  }, []);

  const updateCommentCount = useCallback((postId: string, delta: number) => {
    setPosts((current) =>
      current.map((post) =>
        post.id === postId
          ? { ...post, commentCount: Math.max(0, post.commentCount + delta) }
          : post
      )
    );
  }, []);

  return useMemo(
    () => ({
      posts,
      loading,
      refreshing,
      loadingMore,
      error,
      hasMore,
      load,
      refresh,
      loadMore,
      softRefresh,
      optimisticLike,
      removePost,
      updateCommentCount,
    }),
    [posts, loading, refreshing, loadingMore, error, hasMore, load, refresh, loadMore, softRefresh, optimisticLike, removePost, updateCommentCount]
  );
}
