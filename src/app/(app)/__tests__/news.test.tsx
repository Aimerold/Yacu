import { Alert } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import type { FeedPost } from '@/services/news.service';

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  Redirect: ({ href }: { href: string }) => {
    const { Text } = require('react-native');
    return <Text>{href}</Text>;
  },
  useFocusEffect: (fn: () => void) => {
    const { useEffect } = require('react');
    useEffect(() => {
      fn();
    }, [fn]);
  },
  useRouter: () => ({
    push: mockPush,
    navigate: jest.fn(),
    replace: jest.fn(),
  }),
}));

const mockAppHeaderProps: { showNewsButton?: boolean } = {};

jest.mock('@/components/layout/AppHeader', () => ({
  __esModule: true,
  default: function MockAppHeader(props: { showNewsButton?: boolean }) {
    const { Text } = require('react-native');
    Object.assign(mockAppHeaderProps, props);
    return <Text>AppHeader</Text>;
  },
}));

jest.mock('@/components/ui/Avatar', () => ({
  __esModule: true,
  default: function MockAvatar({ name }: { name: string }) {
    const { Text } = require('react-native');
    return <Text>{`Avatar:${name}`}</Text>;
  },
}));

const mockGetFeed = jest.fn();
const mockCreatePost = jest.fn();
const mockToggleReaction = jest.fn();
const mockDeletePost = jest.fn();
const mockReportPost = jest.fn();

jest.mock('@/services/news.service', () => ({
  getFeed: (...args: unknown[]) => mockGetFeed(...args),
  createPost: (...args: unknown[]) => mockCreatePost(...args),
  toggleReaction: (...args: unknown[]) => mockToggleReaction(...args),
  deletePost: (...args: unknown[]) => mockDeletePost(...args),
  reportPost: (...args: unknown[]) => mockReportPost(...args),
  getNewsErrorMessage: (error: unknown) => {
    const message =
      typeof error === 'string'
        ? error
        : error instanceof Error
          ? error.message
          : typeof error === 'object' && error && 'message' in error
            ? String((error as { message: string }).message)
            : '';

    if (message.includes('post_not_found')) return 'Publication introuvable.';
    if (message.includes('rate_limited')) return 'Tu as publié trop de fois. Réessaie dans un moment.';
    return 'Une erreur est survenue. Réessaie.';
  },
}));

const mockPickImageFromLibrary = jest.fn();
const mockTakePhoto = jest.fn();

jest.mock('@/services/media.service', () => ({
  pickImageFromLibrary: (...args: unknown[]) => mockPickImageFromLibrary(...args),
  takePhoto: (...args: unknown[]) => mockTakePhoto(...args),
  MediaError: class MediaError extends Error {},
}));

jest.mock('@/hooks/useMyProfile', () => ({
  useMyProfile: jest.fn(() => ({
    id: 'user-me',
    username: 'moi',
    display_name: 'Moi',
    avatar_url: null,
  })),
}));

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

// eslint-disable-next-line @typescript-eslint/no-unused-vars
import NewsScreen from '@/app/(app)/news';
import { NewsScreenContent } from '@/features/news/components/NewsScreenContent';

describe('NewsScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Object.keys(mockAppHeaderProps).forEach((key) => delete (mockAppHeaderProps as Record<string, unknown>)[key]);
    jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    mockGetFeed.mockReset().mockResolvedValue([]);
    mockCreatePost.mockReset().mockResolvedValue('post-new');
    mockToggleReaction.mockReset().mockResolvedValue(true);
    mockDeletePost.mockReset().mockResolvedValue(undefined);
    mockReportPost.mockReset().mockResolvedValue(undefined);
    mockPickImageFromLibrary.mockReset().mockResolvedValue(null);
    mockTakePhoto.mockReset().mockResolvedValue(null);
  });

  it('redirige vers chats quand NEWS_ENABLED est false', async () => {
    jest.isolateModules(async () => {
      jest.doMock('@/features/news/config', () => ({
        NEWS_ENABLED: false,
      }));

      const { default: DisabledNewsScreen } = require('@/app/(app)/news');
      const { getByText } = await render(<DisabledNewsScreen />);

      expect(getByText('/(app)/(tabs)/chats')).toBeTruthy();

      jest.dontMock('@/features/news/config');
    });
  });

  it('charge et affiche les publications', async () => {
    mockGetFeed.mockResolvedValueOnce([makePost({ id: 'post-1' })]);

    const { getByText } = await render(<NewsScreenContent />);

    await waitFor(() => {
      expect(getByText('Alice')).toBeTruthy();
    });

    expect(getByText('content-post-1')).toBeTruthy();
    expect(getByText('3')).toBeTruthy();
    expect(getByText('2')).toBeTruthy();
  });

  it('affiche l etat vide', async () => {
    mockGetFeed.mockResolvedValueOnce([]);

    const { getByText } = await render(<NewsScreenContent />);

    await waitFor(() => {
      expect(getByText('Aucune publication pour le moment.')).toBeTruthy();
    });
  });

  it('affiche un bouton retour vers les conversations', async () => {
    mockGetFeed.mockResolvedValueOnce([makePost()]);

    const { getByLabelText } = await render(<NewsScreenContent />);

    await waitFor(() => {
      expect(getByLabelText('Retour aux conversations')).toBeTruthy();
    });
  });

  it('ne montre pas le bouton News par defaut dans AppHeader', async () => {
    mockGetFeed.mockResolvedValueOnce([makePost()]);

    await render(<NewsScreenContent />);

    expect(mockAppHeaderProps.showNewsButton).toBeUndefined();
  });

  it('passe showNewsButton depuis chats', async () => {
    jest.doMock('@/services/conversation.service', () => ({
      getCurrentUserId: jest.fn().mockResolvedValue('user-me'),
      getMyConversations: jest.fn().mockResolvedValue([]),
    }));
    jest.doMock('@/services/message.service', () => ({
      subscribeToMyMessages: jest.fn(() => () => undefined),
    }));

    const { default: ChatsScreen } = require('@/app/(app)/(tabs)/chats');
    await render(<ChatsScreen />);

    await waitFor(() => {
      expect(mockAppHeaderProps.showNewsButton).toBe(true);
    });

    jest.dontMock('@/services/conversation.service');
    jest.dontMock('@/services/message.service');
  });

  it('ne montre pas le bouton News si NEWS_ENABLED est false', async () => {
    jest.doMock('@/services/conversation.service', () => ({
      getCurrentUserId: jest.fn().mockResolvedValue('user-me'),
      getMyConversations: jest.fn().mockResolvedValue([]),
    }));
    jest.doMock('@/services/message.service', () => ({
      subscribeToMyMessages: jest.fn(() => () => undefined),
    }));
    jest.doMock('@/features/news/config', () => ({
      NEWS_ENABLED: false,
    }));

    const { default: ChatsScreen } = require('@/app/(app)/(tabs)/chats');
    const { queryByLabelText } = await render(<ChatsScreen />);

    await waitFor(() => {
      expect(mockAppHeaderProps.showNewsButton).toBe(true);
    });

    expect(queryByLabelText("Ouvrir le fil d'actualité")).toBeNull();

    jest.dontMock('@/services/conversation.service');
    jest.dontMock('@/services/message.service');
    jest.dontMock('@/features/news/config');
  });

  it('affiche une erreur avec un bouton Réessayer', async () => {
    mockGetFeed.mockImplementationOnce(() => Promise.reject(new Error('post_not_found')));

    const { getByText } = await render(<NewsScreenContent />);

    await waitFor(() => {
      expect(getByText('Publication introuvable.')).toBeTruthy();
      expect(getByText('Réessayer')).toBeTruthy();
    });

    mockGetFeed.mockImplementationOnce(() => Promise.resolve([makePost()]));
    await fireEvent.press(getByText('Réessayer'));

    await waitFor(() => {
      expect(mockGetFeed).toHaveBeenCalledTimes(2);
    });
  });



  it('paginate sans doublons', async () => {
    const first = Array.from({ length: 20 }, (_, i) =>
      makePost({ id: `post-page1-${i}`, createdAt: `2024-01-03T00:00:${String(59 - i).padStart(2, '0')}Z` })
    );
    const second = [
      makePost({ id: 'post-page1-0', createdAt: first[0].createdAt }),
      makePost({ id: 'post-2', createdAt: '2024-01-02T00:00:00Z' }),
    ];

    mockGetFeed.mockResolvedValueOnce(first).mockResolvedValueOnce(second);

    const { getByText, getByTestId, queryAllByText } = await render(<NewsScreenContent />);

    await waitFor(() => expect(getByText('content-post-page1-0')).toBeTruthy());

    await fireEvent(getByTestId('news-feed-list'), 'endReached');

    await waitFor(() => expect(getByText('content-post-2')).toBeTruthy());

    expect(mockGetFeed).toHaveBeenCalledTimes(2);
    expect(getByText('content-post-page1-0')).toBeTruthy();
    expect(getByText('content-post-2')).toBeTruthy();
    expect(queryAllByText('content-post-page1-0')).toHaveLength(1);
  });

  it('ignore les appels a loadMore pendant le chargement', async () => {
    const first = Array.from({ length: 20 }, (_, i) =>
      makePost({ id: `post-page1-${i}`, createdAt: `2024-01-03T00:00:${String(59 - i).padStart(2, '0')}Z` })
    );
    const second = [makePost({ id: 'post-2', createdAt: '2024-01-02T00:00:00Z' })];

    mockGetFeed
      .mockImplementationOnce(async () => {
        await new Promise((resolve) => setTimeout(resolve, 200));
        return first;
      })
      .mockResolvedValueOnce(second);

    const { getByText, getByTestId } = await render(<NewsScreenContent />);

    await waitFor(() => expect(getByText('content-post-page1-0')).toBeTruthy());

    await fireEvent(getByTestId('news-feed-list'), 'endReached');
    await fireEvent(getByTestId('news-feed-list'), 'endReached');

    await waitFor(() => expect(getByText('content-post-2')).toBeTruthy());

    expect(mockGetFeed).toHaveBeenCalledTimes(2);
  });

  it('ne pagine pas quand il n y a plus de page', async () => {
    const first = Array.from({ length: 5 }, (_, i) =>
      makePost({ id: `post-page1-${i}`, createdAt: `2024-01-03T00:00:${String(59 - i).padStart(2, '0')}Z` })
    );

    mockGetFeed.mockResolvedValueOnce(first);

    const { getByText, getByTestId } = await render(<NewsScreenContent />);

    await waitFor(() => expect(getByText('content-post-page1-0')).toBeTruthy());

    await fireEvent(getByTestId('news-feed-list'), 'endReached');
    await fireEvent(getByTestId('news-feed-list'), 'endReached');

    await waitFor(() => expect(mockGetFeed).toHaveBeenCalledTimes(1));
  });

  it("met à jour optimiste le J'aime et annule en cas d'echec", async () => {
    mockGetFeed.mockResolvedValueOnce([
      makePost({ id: 'post-like', reactionCount: 3, reactedByMe: false }),
    ]);
    mockToggleReaction.mockImplementationOnce(() => {
      return new Promise((_resolve, reject) => {
        setTimeout(() => reject(new Error('network')), 100);
      });
    });

    const { getByText, getByLabelText } = await render(<NewsScreenContent />);

    await waitFor(() => expect(getByText('content-post-like')).toBeTruthy());

    await fireEvent.press(getByLabelText("J'aime"));

    await waitFor(() => {
      expect(getByText('4')).toBeTruthy();
    });

    await waitFor(() => {
      expect(getByText('3')).toBeTruthy();
    });

    expect(mockToggleReaction).toHaveBeenCalledWith('post-like');
  });

  it('supprime une publication avec confirmation', async () => {
    mockGetFeed.mockResolvedValueOnce([
      makePost({ id: 'post-del', authorId: 'user-me' }),
    ]);

    const { getByLabelText, queryByText } = await render(<NewsScreenContent />);

    await waitFor(() => expect(getByLabelText('Supprimer')).toBeTruthy());

    (Alert.alert as jest.Mock).mockImplementationOnce((_title, _message, buttons) => {
      const confirm = buttons?.find((button: { style?: string }) => button.style === 'destructive');
      if (confirm?.onPress) confirm.onPress();
    });

    await fireEvent.press(getByLabelText('Supprimer'));

    await waitFor(() => {
      expect(queryByText('content-post-del')).toBeNull();
    });

    expect(mockDeletePost).toHaveBeenCalledWith('post-del');
  });

  it('signale une publication', async () => {
    mockGetFeed.mockResolvedValueOnce([makePost({ id: 'post-report' })]);

    const { getByText, getByLabelText } = await render(<NewsScreenContent />);

    await waitFor(() => expect(getByLabelText('Signaler')).toBeTruthy());

    await fireEvent.press(getByLabelText('Signaler'));

    await waitFor(() => {
      expect(getByText('Signaler @alice')).toBeTruthy();
    });

    await fireEvent.press(getByText('Contenu inapproprié'));
    await fireEvent.press(getByText('Envoyer'));

    await waitFor(() => {
      expect(mockReportPost).toHaveBeenCalledWith('post-report', 'inappropriate');
    });
  });

  it('cree une publication texte', async () => {
    mockGetFeed
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([makePost({ id: 'post-new' })]);

    const { getByLabelText, getByText } = await render(<NewsScreenContent />);

    await waitFor(() => {
      expect(getByText('Aucune publication pour le moment.')).toBeTruthy();
    });

    const input = getByLabelText('Contenu de la publication');
    await fireEvent.changeText(input, 'Ma publication');

    const submit = getByLabelText('Publier');
    await fireEvent.press(submit);

    await waitFor(() => {
      expect(mockCreatePost).toHaveBeenCalledWith({
        content: 'Ma publication',
        image: null,
      });
      expect(mockGetFeed).toHaveBeenCalledTimes(2);
    });
  });

  it('cree une publication avec photo', async () => {
    mockGetFeed.mockResolvedValueOnce([]);
    mockPickImageFromLibrary.mockResolvedValueOnce({
      uri: 'file:///photo.jpg',
      base64: 'abc',
      width: 100,
      height: 100,
    });

    const { getByLabelText } = await render(<NewsScreenContent />);

    await waitFor(() => {
      expect(getByLabelText('Publier')).toBeTruthy();
    });

    await fireEvent.press(getByLabelText('Choisir une photo'));

    await waitFor(() => {
      expect(mockPickImageFromLibrary).toHaveBeenCalled();
    });

    await fireEvent.press(getByLabelText('Publier'));

    await waitFor(() => {
      expect(mockCreatePost).toHaveBeenCalledWith({
        content: '',
        image: {
          uri: 'file:///photo.jpg',
          base64: 'abc',
          width: 100,
          height: 100,
        },
      });
    });
  });

  it('conserve la saisie en cas d echec de creation', async () => {
    mockGetFeed.mockResolvedValueOnce([]);
    mockCreatePost.mockRejectedValueOnce(new Error('rate_limited'));

    const { getByLabelText, getByText } = await render(<NewsScreenContent />);

    await waitFor(() => {
      expect(getByText('Aucune publication pour le moment.')).toBeTruthy();
    });

    const input = getByLabelText('Contenu de la publication');
    await fireEvent.changeText(input, 'Trop de posts');

    await fireEvent.press(getByLabelText('Publier'));

    await waitFor(() => {
      expect(getByText('Tu as publié trop de fois. Réessaie dans un moment.')).toBeTruthy();
      expect(input.props.value).toBe('Trop de posts');
    });
  });

  it('desactive le bouton Publier quand rien a publier', async () => {
    mockGetFeed.mockResolvedValueOnce([]);

    const { getByLabelText } = await render(<NewsScreenContent />);

    await waitFor(() => {
      expect(getByLabelText('Publier').props.accessibilityState.disabled).toBe(true);
    });

    const input = getByLabelText('Contenu de la publication');
    await fireEvent.changeText(input, ' ');

    await waitFor(() => {
      expect(getByLabelText('Publier').props.accessibilityState.disabled).toBe(true);
    });
  });
});
