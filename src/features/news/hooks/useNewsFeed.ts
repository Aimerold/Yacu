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
    const previous = postsRef.current.find((post) => post.id === postId);
    if (!previous) return;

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

      setPosts((current) =>
        current.map((post) =>
          post.id === postId
            ? {
                ...post,
                reactionCount: result
                  ? previous.reactedByMe
                    ? previous.reactionCount + 1
                    : previous.reactionCount
                  : previous.reactedByMe
                    ? previous.reactionCount - 1
                    : previous.reactionCount,
                reactedByMe: result ? !previous.reactedByMe : previous.reactedByMe,
              }
            : post
        )
      );
    } catch {
      setPosts((current) =>
        current.map((post) => (post.id === postId ? previous : post))
      );
      throw new Error("Impossible de mettre à jour le J'aime. Réessaie.");
    }
  }, []);

  const removePost = useCallback(async (postId: string) => {
    const removed = postsRef.current.find((post) => post.id === postId);

    setPosts((current) => current.filter((post) => post.id !== postId));

    try {
      await deletePost(postId);
    } catch {
      if (removed) {
        setPosts((current) => mergePosts(current, [removed]));
      }
      throw new Error('Impossible de supprimer la publication. Réessaie.');
    }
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
    }),
    [posts, loading, refreshing, loadingMore, error, hasMore, load, refresh, loadMore, softRefresh, optimisticLike, removePost]
  );
}
