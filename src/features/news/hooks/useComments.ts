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



export type Thread = {
  root: PostComment;
  replies: PostComment[];
  expanded: boolean;
};

export type UseCommentsResult = {
  threads: Thread[];
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  error: string;
  submitting: boolean;
  postGone: boolean;
  text: string;
  sendError: string;
  replyingTo: PostComment | null;
  setText: (value: string) => void;
  setReplyingTo: (comment: PostComment | null) => void;
  toggleExpanded: (rootId: string) => void;
  load: () => Promise<void>;
  loadMore: () => Promise<void>;
  submit: () => Promise<void>;
  remove: (commentId: string) => Promise<void>;
  reset: () => void;
};

function buildThreads(comments: PostComment[]): Thread[] {
  const roots = comments.filter((comment) => comment.parentId === null);
  const repliesByParent = new Map<string, PostComment[]>();

  for (const comment of comments) {
    if (comment.parentId) {
      const list = repliesByParent.get(comment.parentId) ?? [];
      list.push(comment);
      repliesByParent.set(comment.parentId, list);
    }
  }

  return roots.map((root) => ({
    root,
    replies: repliesByParent.get(root.id) ?? [],
    expanded: false,
  }));
}

function computeAfterDelete(
  comments: PostComment[],
  commentId: string
): PostComment[] | null {
  const target = comments.find((comment) => comment.id === commentId);
  if (!target) return null;

  if (target.parentId) {
    return comments.filter((comment) => comment.id !== commentId);
  }

  const hasActiveReplies = comments.some(
    (comment) => comment.parentId === commentId && !comment.isDeleted
  );

  if (hasActiveReplies) {
    return comments.map((comment) =>
      comment.id === commentId
        ? {
            ...comment,
            content: null,
            authorId: null,
            authorUsername: null,
            authorDisplayName: null,
            authorAvatarUrl: null,
            isDeleted: true,
          }
        : comment
    );
  }

  return comments.filter(
    (comment) => comment.id !== commentId && comment.parentId !== commentId
  );
}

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
  myId: string | null,
  onCountChange?: (delta: number) => void
): UseCommentsResult {
  const [comments, setComments] = useState<PostComment[]>([]);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [postGone, setPostGone] = useState(false);
  const [text, setText] = useState('');
  const [sendError, setSendError] = useState('');
  const [replyingTo, setReplyingToState] = useState<PostComment | null>(null);

  const busyRef = useRef(false);
  const submittingRef = useRef(false);
  const requestRef = useRef(0);

  const threads = useMemo(() => {
    const built = buildThreads(comments);
    return built.map((thread) => ({
      ...thread,
      expanded: expandedIds.has(thread.root.id),
    }));
  }, [comments, expandedIds]);

  const setReplyingTo = useCallback((comment: PostComment | null) => {
    setReplyingToState((current) => (current?.id === comment?.id ? current : comment));
  }, []);

  const reset = useCallback(() => {
    ++requestRef.current;
    busyRef.current = false;
    setComments([]);
    setExpandedIds(new Set());
    setHasMore(true);
    setError('');
    setPostGone(false);
    setText('');
    setSendError('');
    setReplyingToState(null);
    setLoading(false);
    setLoadingMore(false);

    submittingRef.current = false;
    setSubmitting(false);
  }, []);

  const toggleExpanded = useCallback((rootId: string) => {
    setExpandedIds((current) => {
      const next = new Set(current);
      if (next.has(rootId)) {
        next.delete(rootId);
      } else {
        next.add(rootId);
      }
      return next;
    });
  }, []);

  const fetchPage = useCallback(
    async (after?: string, append = false) => {
      if (!postId || busyRef.current) return;

      const generation = ++requestRef.current;
      busyRef.current = true;
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError('');

      try {
        const page = await getPostComments(postId, PAGE_SIZE, after);

        if (generation !== requestRef.current) return;

        if (append) {
          setComments((previous) => mergeComments(previous, page));
        } else {
          setComments(page);
          setExpandedIds((current) => {
            const next = new Set<string>();
            const rootIds = new Set(page.map((c) => c.id));
            for (const id of current) {
              if (rootIds.has(id)) next.add(id);
            }
            return next;
          });
        }
        setHasMore(page.length === PAGE_SIZE);
      } catch (e) {
        if (generation !== requestRef.current) return;

        const message = getNewsErrorMessage(e);

        if (message === 'Post not found.' || message.includes('post_not_found')) {
          setPostGone(true);
        } else {
          setError(message);
        }
      } finally {
        if (generation === requestRef.current) {
          setLoading(false);
          setLoadingMore(false);
          busyRef.current = false;
        }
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

    const parentId = replyingTo?.id;

    submittingRef.current = true;
    setSubmitting(true);
    setSendError('');

    try {
      await addComment(postId, trimmed, parentId ?? null);
      setText('');
      setReplyingToState(null);
      onCountChange?.(1);

      const threadId = replyingTo?.parentId ?? replyingTo?.id ?? null;
      if (threadId) {
        setExpandedIds((current) => {
          const next = new Set(current);
          next.add(threadId);
          return next;
        });
      }

      await load();
    } catch (e) {
      const message = getNewsErrorMessage(e);

      if (message === 'Post not found.' || message.includes('post_not_found')) {
        setPostGone(true);
      } else if (
        message === 'This comment is no longer available.' ||
        message.includes('comment_not_found')
      ) {
        setSendError(message);
        setReplyingToState(null);
        setExpandedIds(new Set());
        await load();
      } else {
        setSendError(message);
      }
    } finally {
      setSubmitting(false);
      submittingRef.current = false;
    }
  }, [postId, text, replyingTo, load, onCountChange]);

  const remove = useCallback(
    async (commentId: string) => {
      const previous = comments;
      const next = computeAfterDelete(previous, commentId);
      if (!next) return;

      setComments(next);
      setSendError('');

      try {
        await deleteComment(commentId);
        onCountChange?.(-1);
      } catch (e) {
        setComments(previous);
        setSendError(getNewsErrorMessage(e));
      }
    },
    [comments, onCountChange]
  );

  return useMemo(
    () => ({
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
    }),
    [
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
    ]
  );
}
