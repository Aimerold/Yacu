import { useCallback, useMemo, useRef, useState } from 'react';
import type { PostComment } from '@/services/news.service';
import {
  addComment,
  deleteComment,
  getNewsErrorMessage,
  getPostComments,
} from '@/services/news.service';

const PAGE_SIZE = 50;
export const MAX_COMMENT_LENGTH = 2000;

export type UseCommentsResult = {
  comments: PostComment[];
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  error: string;
  submitting: boolean;
  postGone: boolean;
  text: string;
  sendError: string;
  setText: (value: string) => void;
  load: () => Promise<void>;
  loadMore: () => Promise<void>;
  submit: () => Promise<void>;
  remove: (commentId: string) => Promise<void>;
};

function mergeComments(previous: PostComment[], next: PostComment[]): PostComment[] {
  const seen = new Set<string>();
  const result: PostComment[] = [];

  for (const comment of previous) {
    if (!seen.has(comment.id)) {
      seen.add(comment.id);
      result.push(comment);
    }
  }

  for (const comment of next) {
    if (!seen.has(comment.id)) {
      seen.add(comment.id);
      result.push(comment);
    }
  }

  return result;
}

/** Hook de gestion des commentaires d'une publication. */
export function useComments(
  postId: string | undefined,
  onCountChange?: (delta: number) => void
): UseCommentsResult {
  const [comments, setComments] = useState<PostComment[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [postGone, setPostGone] = useState(false);
  const [text, setText] = useState('');
  const [sendError, setSendError] = useState('');

  const busyRef = useRef(false);
  const submittingRef = useRef(false);

  const fetchPage = useCallback(
    async (after?: string, append = false) => {
      if (!postId || busyRef.current) return;

      busyRef.current = true;
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError('');

      try {
        const page = await getPostComments(postId, PAGE_SIZE, after);

        if (append) {
          setComments((previous) => mergeComments(previous, page));
        } else {
          setComments(page);
        }
        setHasMore(page.length === PAGE_SIZE);
      } catch (e) {
        const message = getNewsErrorMessage(e);

        if (message === 'Publication introuvable.' || message.includes('post_not_found')) {
          setPostGone(true);
        } else {
          setError(message);
        }
      } finally {
        setLoading(false);
        setLoadingMore(false);
        busyRef.current = false;
      }
    },
    [postId]
  );

  const load = useCallback(async () => {
    await fetchPage(undefined, false);
  }, [fetchPage]);

  const loadMore = useCallback(async () => {
    if (busyRef.current || !hasMore || comments.length === 0) return;

    await fetchPage(comments[comments.length - 1]?.createdAt, true);
  }, [fetchPage, hasMore, comments]);

  const submit = useCallback(async () => {
    if (!postId || submittingRef.current) return;

    const trimmed = text.trim();
    if (trimmed.length === 0 || trimmed.length > MAX_COMMENT_LENGTH) return;

    submittingRef.current = true;
    setSubmitting(true);
    setSendError('');

    try {
      await addComment(postId, trimmed);
      setText('');
      onCountChange?.(1);
      await load();
    } catch (e) {
      const message = getNewsErrorMessage(e);

      if (message === 'Publication introuvable.' || message.includes('post_not_found')) {
        setPostGone(true);
      } else {
        setSendError(message);
      }
    } finally {
      setSubmitting(false);
      submittingRef.current = false;
    }
  }, [postId, text, load, onCountChange]);

  const remove = useCallback(
    async (commentId: string) => {
      const previous = comments.find((comment) => comment.id === commentId);

      setComments((current) => current.filter((comment) => comment.id !== commentId));

      try {
        await deleteComment(commentId);
        onCountChange?.(-1);
      } catch (e) {
        if (previous) {
          setComments((current) => mergeComments(current, [previous]));
        }
        throw new Error(getNewsErrorMessage(e));
      }
    },
    [comments, onCountChange]
  );

  return useMemo(
    () => ({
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
    }),
    [
      comments,
      loading,
      loadingMore,
      hasMore,
      error,
      submitting,
      postGone,
      text,
      sendError,
      load,
      loadMore,
      submit,
      remove,
    ]
  );
}
