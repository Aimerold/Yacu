import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { PostComment } from '@/services/news.service';

const mockGetPostComments = jest.fn();
const mockAddComment = jest.fn();
const mockDeleteComment = jest.fn();

jest.mock('@/services/news.service', () => ({
  getPostComments: (...args: unknown[]) => mockGetPostComments(...args),
  addComment: (...args: unknown[]) => mockAddComment(...args),
  deleteComment: (...args: unknown[]) => mockDeleteComment(...args),
  getNewsErrorMessage: (error: unknown) => {
    const message =
      typeof error === 'string'
        ? error
        : error instanceof Error
          ? error.message
          : '';

    if (message.includes('post_not_found')) return 'Publication introuvable.';
    if (message.includes('rate_limited'))
      return 'Tu as commenté trop de fois. Réessaie dans un moment.';
    if (message.includes('forbidden')) return "Tu n'as pas le droit de faire ça.";
    if (message.includes('comment_not_found')) return 'Ce commentaire n\'est plus disponible.';
    return 'Une erreur est survenue. Réessaie.';
  },
}));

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
    expect(result.current.sendError).toBe('Une erreur est survenue. Réessaie.');
  });

  it('retire le bandeau et recharge si la reponse vise un commentaire supprime', async () => {
    mockGetPostComments.mockResolvedValueOnce([
      makeComment({ id: 'root', parentId: null }),
    ]).mockResolvedValueOnce([
      makeComment({ id: 'root', parentId: null }),
    ]);
    mockAddComment.mockRejectedValueOnce(new Error('comment_not_found'));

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
    expect(result.current.sendError).toBe('Ce commentaire n\'est plus disponible.');
    expect(mockGetPostComments).toHaveBeenCalledTimes(2);
  });

  it('supprime un commentaire localement et notifie le changement de compteur', async () => {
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
      expect(result.current.threads).toHaveLength(2);
      expect(result.current.threads[0]?.root.isDeleted).toBe(true);
    });
    expect(onCountChange).toHaveBeenCalledWith(-1);
  });

  it('restaure le commentaire si la suppression echoue', async () => {
    mockGetPostComments.mockResolvedValueOnce([makeComment({ id: 'c1', authorId: 'user-me' })]);
    mockDeleteComment.mockRejectedValueOnce(new Error('forbidden'));

    const { result } = await renderHook(() => useComments('post-1', 'user-me'));

    await act(async () => {
      await result.current.load();
    });

    await expect(
      act(async () => {
        await result.current.remove('c1');
      })
    ).rejects.toThrow("Tu n'as pas le droit de faire ça.");

    await waitFor(() => {
      expect(result.current.threads).toHaveLength(1);
      expect(result.current.threads[0]?.root.isDeleted).toBe(false);
    });
  });

  it('expose postGone si la publication est introuvable', async () => {
    mockGetPostComments.mockRejectedValueOnce(new Error('post_not_found'));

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
    mockAddComment.mockRejectedValueOnce(new Error('post_not_found'));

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
