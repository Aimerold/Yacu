import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { PostComment } from '@/services/news.service';

function flushPromises() {
  return new Promise<void>((resolve) => setImmediate(resolve));
}

const mockGetPostComments = jest.fn();
const mockAddComment = jest.fn();
const mockDeleteComment = jest.fn();

jest.mock('@/services/news.service', () => {
  const mockNewsError = class NewsError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
      this.name = 'NewsError';
    }
  };

  return {
    getPostComments: (...args: unknown[]) => mockGetPostComments(...args),
    addComment: (...args: unknown[]) => mockAddComment(...args),
    deleteComment: (...args: unknown[]) => mockDeleteComment(...args),
    NewsError: mockNewsError,
    getNewsErrorMessage: (error: unknown) => {
      if (error instanceof mockNewsError) {
        const code = error.code;
        if (code === 'post_not_found') return 'Post not found.';
        if (code === 'rate_limited')
          return 'You have commented too many times. Try again in a moment.';
        if (code === 'forbidden') return "You do not have permission to do that.";
        if (code === 'comment_not_found')
          return 'This comment is no longer available.';
        return 'An error occurred. Try again.';
      }

      const message =
        typeof error === 'string'
          ? error
          : error instanceof Error
            ? error.message
            : '';

      if (message.includes('post_not_found')) return 'Post not found.';
      if (message.includes('rate_limited'))
        return 'You have commented too many times. Try again in a moment.';
      if (message.includes('forbidden')) return "You do not have permission to do that.";
      if (message.includes('comment_not_found')) return 'This comment is no longer available.';
      return 'An error occurred. Try again.';
    },
    getNewsErrorCode: (error: unknown) => {
      const e = error as { code?: string; message?: string } | undefined;
      if (e?.code) return e.code;
      const message = e?.message ?? '';
      if (message.includes('post_not_found')) return 'post_not_found';
      if (message.includes('rate_limited')) return 'rate_limited';
      if (message.includes('forbidden')) return 'forbidden';
      if (message.includes('comment_not_found')) return 'comment_not_found';
      return '';
    },
  };
});

import { NewsError } from '@/services/news.service';
import { useComments } from '@/features/news/hooks/useComments';

function makeComment(overrides: Partial<PostComment> = {}): PostComment {
  const id = overrides.id ?? 'comment-1';
  return {
    id,
    postId: 'post-1',
    authorId: 'user-a',
    authorUsername: 'alice',
    authorDisplayName: 'Alice',
    authorAvatarUrl: null,
    content: `content-${id}`,
    createdAt: `2024-01-01T00:00:${String(id.split('-')[1] ?? '0').padStart(2, '0')}Z`,
    parentId: null,
    isDeleted: false,
    ...overrides,
  };
}

describe('useComments', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetPostComments.mockReset().mockResolvedValue([]);
    mockAddComment.mockReset().mockResolvedValue('comment-new');
    mockDeleteComment.mockReset().mockResolvedValue(undefined);
  });

  it('charge les commentaires au chargement', async () => {
    mockGetPostComments.mockResolvedValueOnce([makeComment({ id: 'c1' })]);

    const { result } = await renderHook(() => useComments('post-1', 'user-me'));

    await act(async () => {
      await result.current.load();
    });

    await waitFor(() => {
      expect(result.current.threads).toHaveLength(1);
      expect(result.current.threads[0]?.root.id).toBe('c1');
    });

    expect(mockGetPostComments).toHaveBeenCalledWith('post-1', 50, undefined);
  });

  it('groupe les reponses sous le bon commentaire principal', async () => {
    mockGetPostComments.mockResolvedValueOnce([
      makeComment({ id: 'root', parentId: null }),
      makeComment({ id: 'r1', parentId: 'root' }),
      makeComment({ id: 'r2', parentId: 'root' }),
    ]);

    const { result } = await renderHook(() => useComments('post-1', 'user-me'));

    await act(async () => {
      await result.current.load();
    });

    await waitFor(() => {
      expect(result.current.threads).toHaveLength(1);
      expect(result.current.threads[0]?.replies).toHaveLength(2);
      expect(result.current.threads[0]?.replies.map((r) => r.id)).toEqual(['r1', 'r2']);
    });
  });

  it('paginate avec after et evite les doublons par id', async () => {
    const firstPage = Array.from({ length: 50 }, (_, i) =>
      makeComment({ id: `c${i + 1}`, createdAt: `2024-01-01T00:00:${String(i + 1).padStart(2, '0')}Z` })
    );

    mockGetPostComments
      .mockResolvedValueOnce(firstPage)
      .mockResolvedValueOnce([
        makeComment({ id: 'c50', createdAt: '2024-01-01T00:00:50Z' }),
        makeComment({ id: 'c51', createdAt: '2024-01-01T00:00:51Z' }),
      ]);

    const { result } = await renderHook(() => useComments('post-1', 'user-me'));

    await act(async () => {
      await result.current.load();
    });

    await waitFor(() => expect(result.current.threads).toHaveLength(50));
    expect(result.current.hasMore).toBe(true);

    await act(async () => {
      await result.current.loadMore();
    });

    await waitFor(() => {
      expect(result.current.threads).toHaveLength(51);
      expect(result.current.threads[50]?.root.id).toBe('c51');
    });

    expect(mockGetPostComments).toHaveBeenLastCalledWith(
      'post-1',
      50,
      '2024-01-01T00:00:50Z'
    );
  });

  it('bloque les appels simultanes de pagination', async () => {
    jest.useFakeTimers();

    mockGetPostComments.mockImplementationOnce(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      return [makeComment({ id: 'c1' })];
    });

    const { result } = await renderHook(() => useComments('post-1', 'user-me'));

    const first = act(async () => {
      await result.current.load();
    });

    await act(async () => {
      await result.current.loadMore();
    });

    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    await first;

    expect(mockGetPostComments).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
  });

  it('ajoute un commentaire avec succes et notifie le changement de compteur', async () => {
    mockGetPostComments.mockResolvedValueOnce([]);

    const onCountChange = jest.fn();
    const { result } = await renderHook(() => useComments('post-1', 'user-me', onCountChange));

    await act(async () => {
      await result.current.load();
    });

    await act(async () => {
      result.current.setText('Super !');
    });

    await act(async () => {
      await result.current.submit();
    });

    expect(mockAddComment).toHaveBeenCalledWith('post-1', 'Super !', null);
    expect(onCountChange).toHaveBeenCalledWith(1);
    expect(result.current.text).toBe('');
    expect(mockGetPostComments).toHaveBeenCalledTimes(2);
  });

  it('envoie une reponse avec le bon parentId et deplie le fil', async () => {
    mockGetPostComments.mockResolvedValueOnce([
      makeComment({ id: 'root', parentId: null }),
    ]).mockResolvedValueOnce([
      makeComment({ id: 'root', parentId: null }),
      makeComment({ id: 'reply', parentId: 'root' }),
    ]);

    const onCountChange = jest.fn();
    const { result } = await renderHook(() => useComments('post-1', 'user-me', onCountChange));

    await act(async () => {
      await result.current.load();
    });

    const target = result.current.threads[0]?.root;
    expect(target).toBeDefined();

    await act(() => {
      result.current.setReplyingTo(target!);
      result.current.setText('Réponse !');
    });

    await act(async () => {
      await result.current.submit();
    });

    expect(mockAddComment).toHaveBeenCalledWith('post-1', 'Réponse !', 'root');
    expect(onCountChange).toHaveBeenCalledWith(1);
    expect(result.current.replyingTo).toBeNull();
    expect(result.current.threads[0]?.expanded).toBe(true);
    expect(result.current.threads[0]?.replies.map((r) => r.id)).toContain('reply');
  });

  it('ignore un texte vide apres nettoyage', async () => {
    mockGetPostComments.mockResolvedValueOnce([]);

    const onCountChange = jest.fn();
    const { result } = await renderHook(() => useComments('post-1', 'user-me', onCountChange));

    await act(async () => {
      await result.current.load();
    });

    await act(async () => {
      result.current.setText('   ');
    });

    await act(async () => {
      await result.current.submit();
    });

    expect(mockAddComment).not.toHaveBeenCalled();
    expect(onCountChange).not.toHaveBeenCalled();
  });

  it('ignore un second appui pendant l envoi', async () => {
    jest.useFakeTimers();

    mockGetPostComments.mockResolvedValueOnce([]);
    mockAddComment.mockImplementationOnce(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      return 'comment-new';
    });

    const { result } = await renderHook(() => useComments('post-1', 'user-me'));

    await act(async () => {
      await result.current.load();
    });

    await act(async () => {
      result.current.setText('Super !');
    });

    const submitPromise = act(async () => {
      await result.current.submit();
    });

    await act(async () => {
      await result.current.submit();
    });

    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    await submitPromise;

    expect(mockAddComment).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
  });

  it('conserve le texte saisi en cas d echec', async () => {
    mockGetPostComments.mockResolvedValueOnce([]);
    mockAddComment.mockRejectedValueOnce(new Error('network'));

    const { result } = await renderHook(() => useComments('post-1', 'user-me'));

    await act(async () => {
      await result.current.load();
    });

    await act(async () => {
      result.current.setText('Super !');
    });

    await act(async () => {
      await result.current.submit();
    });

    expect(result.current.text).toBe('Super !');
    expect(result.current.sendError).toBe('An error occurred. Try again.');
  });

  it('retire le bandeau et recharge si la reponse vise un commentaire supprime', async () => {
    mockGetPostComments.mockResolvedValueOnce([
      makeComment({ id: 'root', parentId: null }),
    ]).mockResolvedValueOnce([
      makeComment({ id: 'root', parentId: null }),
    ]);
    mockAddComment.mockRejectedValueOnce(
      new NewsError('comment_not_found', 'This comment is no longer available.')
    );

    const { result } = await renderHook(() => useComments('post-1', 'user-me'));

    await act(async () => {
      await result.current.load();
    });

    const target = result.current.threads[0]?.root;

    await act(() => {
      result.current.setReplyingTo(target!);
      result.current.setText('Réponse !');
    });

    await act(async () => {
      await result.current.submit();
    });

    expect(result.current.replyingTo).toBeNull();
    expect(result.current.sendError).toBe('This comment is no longer available.');
    expect(mockGetPostComments).toHaveBeenCalledTimes(2);
  });

  it('reinitialise l etat avec reset', async () => {
    mockGetPostComments.mockResolvedValueOnce([makeComment({ id: 'c1' })]);

    const { result } = await renderHook(() => useComments('post-1', 'user-me'));

    await act(async () => {
      await result.current.load();
    });

    await act(() => {
      result.current.setText('Texte');
      result.current.setReplyingTo(result.current.threads[0]?.root!);
      result.current.toggleExpanded('c1');
    });

    await act(() => {
      result.current.reset();
    });

    expect(result.current.threads).toHaveLength(0);
    expect(result.current.text).toBe('');
    expect(result.current.replyingTo).toBeNull();
    expect(result.current.hasMore).toBe(true);
    expect(result.current.sendError).toBe('');
  });

  function createDeferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((res) => {
      resolve = res;
    });
    return { promise, resolve };
  }

  it('reset autorise un nouveau load et ignore la reponse de l ancienne generation', async () => {
    const firstDeferred = createDeferred<PostComment[]>();
    const secondDeferred = createDeferred<PostComment[]>();

    mockGetPostComments
      .mockReturnValueOnce(firstDeferred.promise)
      .mockReturnValueOnce(secondDeferred.promise);

    const { result } = await renderHook(() => useComments('post-1', 'user-me'));

    let firstLoad: Promise<void>;

    await act(async () => {
      firstLoad = result.current.load();
    });

    expect(result.current.loading).toBe(true);

    await act(async () => {
      result.current.reset();
      await flushPromises();
    });

    expect(result.current.loading).toBe(false);
    expect(result.current.threads).toHaveLength(0);

    let secondLoad: Promise<void>;

    await act(async () => {
      secondLoad = result.current.load();
    });

    expect(result.current.loading).toBe(true);

    await act(async () => {
      firstDeferred.resolve([makeComment({ id: 'old' })]);
      await flushPromises();
    });

    await act(async () => {
      await firstLoad;
      await flushPromises();
    });

    expect(result.current.threads).toHaveLength(0);
    expect(result.current.loading).toBe(true);

    await act(async () => {
      secondDeferred.resolve([makeComment({ id: 'new' })]);
    });

    await act(async () => {
      await secondLoad;
      await flushPromises();
    });

    expect(result.current.loading).toBe(false);
    expect(result.current.threads).toHaveLength(1);
    expect(result.current.threads[0]?.root.id).toBe('new');
  });

  it('reset pendant le chargement permet un nouveau load et ignore la reponse perimee', async () => {
    const firstDeferred = createDeferred<PostComment[]>();
    const secondDeferred = createDeferred<PostComment[]>();

    mockGetPostComments
      .mockReturnValueOnce(firstDeferred.promise)
      .mockReturnValueOnce(secondDeferred.promise);

    const { result } = await renderHook(() => useComments('post-1', 'user-me'));

    let firstLoad: Promise<void>;

    await act(async () => {
      firstLoad = result.current.load();
    });

    expect(result.current.loading).toBe(true);

    await act(async () => {
      result.current.reset();
      await flushPromises();
    });

    expect(result.current.loading).toBe(false);
    expect(result.current.threads).toHaveLength(0);

    let secondLoad: Promise<void>;

    await act(async () => {
      secondLoad = result.current.load();
    });

    expect(result.current.loading).toBe(true);

    await act(async () => {
      firstDeferred.resolve([makeComment({ id: 'old' })]);
      await flushPromises();
    });

    await act(async () => {
      await firstLoad;
      await flushPromises();
    });

    expect(result.current.loading).toBe(true);
    expect(result.current.threads).toHaveLength(0);

    await act(async () => {
      secondDeferred.resolve([makeComment({ id: 'after-reset' })]);
    });

    await act(async () => {
      await secondLoad;
      await flushPromises();
    });

    await waitFor(() => expect(result.current.threads).toHaveLength(1));
    expect(result.current.loading).toBe(false);
    expect(result.current.threads[0]?.root.id).toBe('after-reset');
  });

  it('la reponse perimee n ecrase pas loading ni les threads de la requete courante', async () => {
    const firstDeferred = createDeferred<PostComment[]>();
    const secondDeferred = createDeferred<PostComment[]>();

    mockGetPostComments
      .mockReturnValueOnce(firstDeferred.promise)
      .mockReturnValueOnce(secondDeferred.promise);

    const { result } = await renderHook(() => useComments('post-1', 'user-me'));

    let firstLoad: Promise<void>;

    await act(async () => {
      firstLoad = result.current.load();
    });

    expect(result.current.loading).toBe(true);

    await act(async () => {
      result.current.reset();
      await flushPromises();
    });

    let secondLoad: Promise<void>;

    await act(async () => {
      secondLoad = result.current.load();
    });

    await act(async () => {
      firstDeferred.resolve([makeComment({ id: 'old' })]);
      await flushPromises();
    });

    await act(async () => {
      await firstLoad;
      await flushPromises();
    });

    expect(result.current.loading).toBe(true);
    expect(result.current.threads).toHaveLength(0);

    await act(async () => {
      secondDeferred.resolve([makeComment({ id: 'current' })]);
    });

    await act(async () => {
      await secondLoad;
      await flushPromises();
    });

    expect(result.current.loading).toBe(false);
    expect(result.current.threads).toHaveLength(1);
    expect(result.current.threads[0]?.root.id).toBe('current');
  });

  it('envoie une reponse a une reponse et deplie le fil du principal', async () => {
    mockGetPostComments
      .mockResolvedValueOnce([
        makeComment({ id: 'root', parentId: null }),
        makeComment({ id: 'reply', parentId: 'root' }),
      ])
      .mockResolvedValueOnce([
        makeComment({ id: 'root', parentId: null }),
        makeComment({ id: 'reply', parentId: 'root' }),
        makeComment({ id: 'nested', parentId: 'reply' }),
      ]);

    const { result } = await renderHook(() => useComments('post-1', 'user-me'));

    await act(async () => {
      await result.current.load();
    });

    const reply = result.current.threads[0]?.replies[0];
    expect(reply).toBeDefined();

    await act(() => {
      result.current.setReplyingTo(reply!);
      result.current.setText('Réponse imbriquée');
    });

    await act(async () => {
      await result.current.submit();
    });

    expect(mockAddComment).toHaveBeenCalledWith(
      'post-1',
      'Réponse imbriquée',
      'reply'
    );
    expect(result.current.threads[0]?.expanded).toBe(true);
  });

  it('supprime un commentaire principal sans reponses et notifie le changement de compteur', async () => {
    mockGetPostComments.mockResolvedValueOnce([
      makeComment({ id: 'c1', authorId: 'user-me' }),
      makeComment({ id: 'c2', authorId: 'user-me' }),
    ]);

    const onCountChange = jest.fn();
    const { result } = await renderHook(() => useComments('post-1', 'user-me', onCountChange));

    await act(async () => {
      await result.current.load();
    });

    await act(async () => {
      await result.current.remove('c1');
    });

    expect(mockDeleteComment).toHaveBeenCalledWith('c1');
    await waitFor(() => {
      expect(result.current.threads).toHaveLength(1);
      expect(result.current.threads[0]?.root.id).toBe('c2');
    });
    expect(onCountChange).toHaveBeenCalledWith(-1);
  });

  it('marque un commentaire principal avec reponses comme supprime', async () => {
    mockGetPostComments.mockResolvedValueOnce([
      makeComment({ id: 'root', authorId: 'user-me' }),
      makeComment({ id: 'r1', authorId: 'user-b', parentId: 'root' }),
    ]);

    const onCountChange = jest.fn();
    const { result } = await renderHook(() => useComments('post-1', 'user-me', onCountChange));

    await act(async () => {
      await result.current.load();
    });

    await act(async () => {
      await result.current.remove('root');
    });

    expect(mockDeleteComment).toHaveBeenCalledWith('root');
    await waitFor(() => {
      expect(result.current.threads).toHaveLength(1);
      expect(result.current.threads[0]?.root.isDeleted).toBe(true);
      expect(result.current.threads[0]?.replies).toHaveLength(1);
    });
    expect(onCountChange).toHaveBeenCalledWith(-1);
  });

  it('retire une reponse de la liste apres suppression', async () => {
    mockGetPostComments.mockResolvedValueOnce([
      makeComment({ id: 'root', authorId: 'user-me' }),
      makeComment({ id: 'r1', authorId: 'user-me', parentId: 'root' }),
    ]);

    const onCountChange = jest.fn();
    const { result } = await renderHook(() => useComments('post-1', 'user-me', onCountChange));

    await act(async () => {
      await result.current.load();
    });

    await act(async () => {
      await result.current.remove('r1');
    });

    expect(mockDeleteComment).toHaveBeenCalledWith('r1');
    await waitFor(() => {
      expect(result.current.threads).toHaveLength(1);
      expect(result.current.threads[0]?.replies).toHaveLength(0);
    });
    expect(onCountChange).toHaveBeenCalledWith(-1);
  });

  it('restaure le commentaire et affiche le message si la suppression echoue', async () => {
    mockGetPostComments.mockResolvedValueOnce([makeComment({ id: 'c1', authorId: 'user-me' })]);
    mockDeleteComment.mockRejectedValueOnce(new Error('forbidden'));

    const onCountChange = jest.fn();
    const { result } = await renderHook(() => useComments('post-1', 'user-me', onCountChange));

    await act(async () => {
      await result.current.load();
    });

    await act(async () => {
      await result.current.remove('c1');
    });

    await waitFor(() => {
      expect(result.current.threads).toHaveLength(1);
      expect(result.current.threads[0]?.root.isDeleted).toBe(false);
      expect(result.current.sendError).toBe("You do not have permission to do that.");
    });
    expect(onCountChange).not.toHaveBeenCalled();
  });

  it('expose postGone si la publication est introuvable', async () => {
    mockGetPostComments.mockRejectedValueOnce(
      new NewsError('post_not_found', 'Post not found.')
    );

    const { result } = await renderHook(() => useComments('post-1', 'user-me'));

    await act(async () => {
      await result.current.load();
    });

    await waitFor(() => {
      expect(result.current.postGone).toBe(true);
      expect(result.current.error).toBe('');
    });
  });

  it('expose postGone si l ajout echoue avec post_not_found', async () => {
    mockGetPostComments.mockResolvedValueOnce([]);
    mockAddComment.mockRejectedValueOnce(
      new NewsError('post_not_found', 'Post not found.')
    );

    const { result } = await renderHook(() => useComments('post-1', 'user-me'));

    await act(async () => {
      await result.current.load();
    });

    await act(async () => {
      result.current.setText('Super !');
    });

    await act(async () => {
      await result.current.submit();
    });

    await waitFor(() => expect(result.current.postGone).toBe(true));
  });
});
