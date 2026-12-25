import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { FeedPost } from '@/services/news.service';

const mockGetFeed = jest.fn();
const mockToggleReaction = jest.fn();
const mockDeletePost = jest.fn();

jest.mock('@/services/news.service', () => ({
  getFeed: (...args: unknown[]) => mockGetFeed(...args),
  toggleReaction: (...args: unknown[]) => mockToggleReaction(...args),
  deletePost: (...args: unknown[]) => mockDeletePost(...args),
  getNewsErrorMessage: (error: unknown) => {
    const message =
      typeof error === 'string'
        ? error
        : error instanceof Error
          ? error.message
          : '';

    if (message.includes('post_not_found')) return 'Publication introuvable.';
    if (message.includes('rate_limited'))
      return 'Tu as publié trop de fois. Réessaie dans un moment.';
    return 'Une erreur est survenue. Réessaie.';
  },
}));

import { useNewsFeed } from '@/features/news/hooks/useNewsFeed';

function makePost(overrides: Partial<FeedPost> = {}): FeedPost {
  const id = overrides.id ?? 'post-1';
  return {
    id,
    authorId: 'user-other',
    authorUsername: 'alice',
    authorDisplayName: 'Alice',
    authorAvatarUrl: null,
    content: `content-${id}`,
    imagePath: null,
    imageUrl: null,
    visibility: 'public',
    createdAt: new Date(Date.now() - 60_000).toISOString(),
    reactionCount: 3,
    commentCount: 2,
    reactedByMe: false,
    ...overrides,
  };
}

describe('useNewsFeed', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useRealTimers();
    mockGetFeed.mockReset().mockResolvedValue([]);
    mockToggleReaction.mockReset().mockResolvedValue(true);
    mockDeletePost.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('charge normalement quand la liste est vide', async () => {
    mockGetFeed.mockResolvedValueOnce([makePost({ id: 'post-1' })]);

    const { result } = await renderHook(() => useNewsFeed());

    expect(result.current.loading).toBe(true);

    await act(async () => {
      await result.current.softRefresh();
    });

    await waitFor(() => {
      expect(result.current.posts).toHaveLength(1);
      expect(result.current.posts[0]?.id).toBe('post-1');
      expect(result.current.loading).toBe(false);
    });

    expect(mockGetFeed).toHaveBeenCalledTimes(1);
    expect(mockGetFeed).toHaveBeenCalledWith(20, undefined);
  });

  it('ne rafraichit pas si le dernier chargement date de moins de 60 s', async () => {
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(0);
    mockGetFeed.mockResolvedValueOnce([makePost({ id: 'post-1' })]);

    const { result } = await renderHook(() => useNewsFeed());

    await act(async () => {
      await result.current.softRefresh();
    });

    await waitFor(() => expect(result.current.posts).toHaveLength(1));

    nowSpy.mockReturnValue(59_999);

    await act(async () => {
      await result.current.softRefresh();
    });

    expect(mockGetFeed).toHaveBeenCalledTimes(1);
    expect(result.current.posts).toHaveLength(1);
  });

  it('rafraichit apres 60 s sans vider la liste et fusionne par id', async () => {
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(0);

    mockGetFeed
      .mockResolvedValueOnce([makePost({ id: 'post-1', createdAt: '2024-01-03T00:00:02Z' })])
      .mockResolvedValueOnce([
        makePost({ id: 'post-1', createdAt: '2024-01-03T00:00:02Z' }),
        makePost({ id: 'post-2', createdAt: '2024-01-03T00:00:01Z' }),
      ]);

    const { result } = await renderHook(() => useNewsFeed());

    await act(async () => {
      await result.current.softRefresh();
    });

    await waitFor(() => expect(result.current.posts).toHaveLength(1));
    expect(result.current.posts[0]?.id).toBe('post-1');

    nowSpy.mockReturnValue(61_000);

    await act(async () => {
      await result.current.softRefresh();
    });

    await waitFor(() => expect(result.current.posts).toHaveLength(2));

    expect(result.current.posts.map((post) => post.id)).toEqual(['post-1', 'post-2']);
    expect(result.current.posts).toHaveLength(2);
  });

  it('conserve la liste si le rafraichissement en arriere-plan echoue', async () => {
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(0);

    mockGetFeed
      .mockResolvedValueOnce([makePost({ id: 'post-1' })])
      .mockRejectedValueOnce(new Error('network'));

    const { result } = await renderHook(() => useNewsFeed());

    await act(async () => {
      await result.current.softRefresh();
    });

    await waitFor(() => expect(result.current.posts).toHaveLength(1));

    nowSpy.mockReturnValue(61_000);

    await act(async () => {
      await result.current.softRefresh();
    });

    await waitFor(() => expect(mockGetFeed).toHaveBeenCalledTimes(2));

    expect(result.current.posts).toHaveLength(1);
    expect(result.current.error).toBe('');
  });

  it('refresh recharge la premiere page', async () => {
    mockGetFeed
      .mockResolvedValueOnce([makePost({ id: 'post-1' })])
      .mockResolvedValueOnce([makePost({ id: 'post-2' })]);

    const { result } = await renderHook(() => useNewsFeed());

    await act(async () => {
      await result.current.softRefresh();
    });

    await waitFor(() => expect(result.current.posts).toHaveLength(1));

    await act(async () => {
      await result.current.refresh();
    });

    await waitFor(() => {
      expect(result.current.posts).toHaveLength(1);
      expect(result.current.posts[0]?.id).toBe('post-2');
    });

    expect(mockGetFeed).toHaveBeenCalledTimes(2);
    expect(mockGetFeed).toHaveBeenLastCalledWith(20, undefined);
  });

  it('ignore loadMore pendant un chargement', async () => {
    jest.useFakeTimers();

    mockGetFeed.mockImplementationOnce(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      return [makePost({ id: 'post-1' })];
    });

    const { result } = await renderHook(() => useNewsFeed());

    const refreshPromise = act(async () => {
      await result.current.softRefresh();
    });

    await act(async () => {
      await result.current.loadMore();
    });

    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    await refreshPromise;

    await waitFor(() => expect(result.current.posts).toHaveLength(1));

    expect(mockGetFeed).toHaveBeenCalledTimes(1);

    jest.useRealTimers();
  });

  it('ignore loadMore quand il n y a plus de page', async () => {
    mockGetFeed.mockResolvedValueOnce([makePost({ id: 'post-1' })]);

    const { result } = await renderHook(() => useNewsFeed());

    await act(async () => {
      await result.current.softRefresh();
    });

    await waitFor(() => expect(result.current.posts).toHaveLength(1));
    expect(result.current.hasMore).toBe(false);

    await act(async () => {
      await result.current.loadMore();
    });

    expect(mockGetFeed).toHaveBeenCalledTimes(1);
  });

  it('ignore un second J aime pendant la bascule', async () => {
    let resolveToggle = (_value: boolean) => {};
    let firstLike: Promise<void>;
    mockGetFeed.mockResolvedValueOnce([
      makePost({ id: 'post-1', reactionCount: 3, reactedByMe: false }),
    ]);
    mockToggleReaction.mockImplementationOnce(
      () => new Promise<boolean>((resolve) => {
        resolveToggle = resolve;
      })
    );

    const { result } = await renderHook(() => useNewsFeed());

    await act(async () => {
      await result.current.softRefresh();
    });

    await waitFor(() => expect(result.current.posts).toHaveLength(1));

    await act(() => {
      firstLike = result.current.optimisticLike('post-1');
      void result.current.optimisticLike('post-1');
    });

    expect(mockToggleReaction).toHaveBeenCalledTimes(1);
    expect(result.current.posts[0]?.reactionCount).toBe(4);
    expect(result.current.posts[0]?.reactedByMe).toBe(true);

    await act(async () => {
      resolveToggle(true);
      await firstLike;
    });

    expect(result.current.posts[0]?.reactionCount).toBe(4);
    expect(result.current.posts[0]?.reactedByMe).toBe(true);
  });

  it('restaure la publication a son index apres echec de suppression', async () => {
    mockGetFeed.mockResolvedValueOnce([
      makePost({ id: 'post-1' }),
      makePost({ id: 'post-2' }),
      makePost({ id: 'post-3' }),
    ]);
    mockDeletePost.mockRejectedValueOnce(new Error('network'));

    const { result } = await renderHook(() => useNewsFeed());

    await act(async () => {
      await result.current.softRefresh();
    });

    await waitFor(() => expect(result.current.posts).toHaveLength(3));

    let caught: Error | undefined;
    await act(async () => {
      try {
        await result.current.removePost('post-2');
      } catch (error) {
        caught = error as Error;
      }
    });

    expect(caught?.message).toBe('Impossible de supprimer la publication. Réessaie.');

    await waitFor(() => {
      expect(result.current.posts).toHaveLength(3);
      expect(result.current.posts.map((post) => post.id)).toEqual([
        'post-1',
        'post-2',
        'post-3',
      ]);
    });
  });

  it('ne vide pas la liste si load est appele pendant un chargement', async () => {
    let resolveFeed = (_value: FeedPost[]) => {};
    mockGetFeed.mockImplementationOnce(
      () =>
        new Promise<FeedPost[]>((resolve) => {
          resolveFeed = resolve;
        })
    );

    const { result } = await renderHook(() => useNewsFeed());

    let firstLoad: Promise<void>;
    await act(() => {
      firstLoad = result.current.load();
    });

    expect(result.current.posts).toEqual([]);

    await act(async () => {
      await result.current.load();
    });

    await act(async () => {
      resolveFeed([makePost({ id: 'post-1' })]);
      await firstLoad;
    });

    await waitFor(() => {
      expect(result.current.posts).toHaveLength(1);
    });

    expect(mockGetFeed).toHaveBeenCalledTimes(1);
  });
});
