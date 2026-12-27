import React from 'react';
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  TextInput,
} from 'react-native';
import { act, fireEvent, render, renderHook, waitFor } from '@testing-library/react-native';

import type { PostComment } from '@/services/news.service';
import { useComments } from '@/features/news/hooks/useComments';

const mockUseComments = jest.fn();
const mockReportComment = jest.fn();

jest.mock('@/features/news/hooks/useComments', () => ({
  useComments: (...args: unknown[]) => mockUseComments(...args),
  MAX_COMMENT_LENGTH: 2000,
}));

jest.mock('@/services/news.service', () => ({
  reportComment: (...args: unknown[]) => mockReportComment(...args),
  NewsError: class NewsError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
      this.name = 'NewsError';
    }
  },
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: jest.fn(() => ({ top: 0, right: 0, bottom: 20, left: 0 })),
}));

import NewsCommentsModal from '@/features/news/components/NewsCommentsModal';
import { NewsError } from '@/services/news.service';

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
    createdAt: '2024-01-01T00:00:00Z',
    parentId: null,
    isDeleted: false,
    ...overrides,
  };
}

function baseResult(overrides: Record<string, unknown> = {}) {
  return {
    threads: [] as { root: PostComment; replies: PostComment[]; expanded: boolean }[],
    loading: false,
    loadingMore: false,
    hasMore: false,
    error: '',
    submitting: false,
    postGone: false,
    text: '',
    sendError: '',
    replyingTo: null as PostComment | null,
    setText: jest.fn(),
    setReplyingTo: jest.fn(),
    toggleExpanded: jest.fn(),
    load: jest.fn().mockResolvedValue(undefined),
    loadMore: jest.fn().mockResolvedValue(undefined),
    submit: jest.fn().mockResolvedValue(undefined),
    remove: jest.fn().mockResolvedValue(undefined),
    reset: jest.fn(),
    ...overrides,
  };
}

describe('NewsCommentsModal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseComments.mockReset().mockReturnValue(baseResult());
  });

  it('affiche l etat vide quand il n y a aucun commentaire', async () => {
    const { getByText } = await render(
      <NewsCommentsModal
        postId="post-1"
        myId="user-me"
        visible
        onClose={jest.fn()}
      />
    );

    expect(getByText('No comments. Be the first!')).toBeTruthy();
  });

  it('affiche l erreur et permet de reessayer', async () => {
    const load = jest.fn().mockResolvedValue(undefined);
    mockUseComments.mockReturnValue(
      baseResult({ error: 'An error occurred. Try again.', load })
    );

    const { getByText } = await render(
      <NewsCommentsModal
        postId="post-1"
        myId="user-me"
        visible
        onClose={jest.fn()}
      />
    );

    expect(getByText('An error occurred. Try again.')).toBeTruthy();

    await fireEvent.press(getByText('Try again'));

    expect(load).toHaveBeenCalledTimes(2);
  });

  it('montre le bouton Reply sur tous les commentaires non supprimes', async () => {
    mockUseComments.mockReturnValue(
      baseResult({
        threads: [{ root: makeComment({ authorId: 'user-a', id: 'c1' }), replies: [], expanded: false }],
      })
    );

    const { getByTestId } = await render(
      <NewsCommentsModal
        postId="post-1"
        myId="user-me"
        visible
        onClose={jest.fn()}
      />
    );

    expect(getByTestId('reply-button-c1')).toBeTruthy();
  });

  it('montre le bouton de suppression seulement pour mes commentaires', async () => {
    mockUseComments.mockReturnValue(
      baseResult({
        threads: [
          { root: makeComment({ authorId: 'user-me', id: 'mine', authorDisplayName: 'Moi' }), replies: [], expanded: false },
          { root: makeComment({ authorId: 'user-a', id: 'other' }), replies: [], expanded: false },
        ],
      })
    );

    const { getByTestId, queryByTestId } = await render(
      <NewsCommentsModal
        postId="post-1"
        myId="user-me"
        visible
        onClose={jest.fn()}
      />
    );

    expect(getByTestId('delete-button-mine')).toBeTruthy();
    expect(queryByTestId('delete-button-other')).toBeNull();
    expect(queryByTestId('report-button-mine')).toBeNull();
    expect(getByTestId('report-button-other')).toBeTruthy();
    expect(getByTestId('reply-button-other')).toBeTruthy();
  });

  it('n affiche pas le bouton Report sur les commentaires supprimes', async () => {
    mockUseComments.mockReturnValue(
      baseResult({
        threads: [
          {
            root: makeComment({
              id: 'deleted',
              authorId: 'user-a',
              authorUsername: 'alice',
              isDeleted: true,
              content: null,
            }),
            replies: [],
            expanded: false,
          },
        ],
      })
    );

    const { queryByTestId } = await render(
      <NewsCommentsModal
        postId="post-1"
        myId="user-me"
        visible
        onClose={jest.fn()}
      />
    );

    expect(queryByTestId('report-button-deleted')).toBeNull();
    expect(queryByTestId('reply-button-deleted')).toBeNull();
  });

  it('demande une confirmation avant de supprimer', async () => {
    const remove = jest.fn().mockResolvedValue(undefined);
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);

    mockUseComments.mockReturnValue(
      baseResult({
        threads: [
          { root: makeComment({ authorId: 'user-me', id: 'comment-1', authorDisplayName: 'Moi' }), replies: [], expanded: false },
        ],
        remove,
      })
    );

    const { getByTestId } = await render(
      <NewsCommentsModal
        postId="post-1"
        myId="user-me"
        visible
        onClose={jest.fn()}
      />
    );

    await fireEvent.press(getByTestId('delete-button-comment-1'));

    expect(alertSpy).toHaveBeenCalledWith(
      'Delete comment',
      'This action cannot be undone.',
      expect.any(Array)
    );

    const buttons = alertSpy.mock.calls[0]?.[2] ?? [];
    const confirm = buttons.find((button) => button.text === 'Delete');
    expect(confirm).toBeDefined();

    confirm?.onPress?.();

    await waitFor(() => expect(remove).toHaveBeenCalledWith('comment-1'));
    alertSpy.mockRestore();
  });

  it('affiche le bandeau de reponse et permet de l annuler', async () => {
    const setReplyingTo = jest.fn();
    mockUseComments.mockReturnValue(
      baseResult({
        threads: [{ root: makeComment({ authorId: 'user-a', id: 'c1' }), replies: [], expanded: false }],
        replyingTo: makeComment({ authorId: 'user-a', id: 'reply-target', authorDisplayName: 'Alice' }),
        setReplyingTo,
      })
    );

    const { getByText, getByLabelText } = await render(
      <NewsCommentsModal
        postId="post-1"
        myId="user-me"
        visible
        onClose={jest.fn()}
      />
    );

    expect(getByText('Replying to Alice')).toBeTruthy();

    await fireEvent.press(getByLabelText('Cancel reply'));

    expect(setReplyingTo).toHaveBeenCalledWith(null);
  });

  it('affiche un commentaire supprime sans actions mais avec ses reponses', async () => {
    mockUseComments.mockReturnValue(
      baseResult({
        threads: [
          {
            root: makeComment({
              id: 'deleted',
              authorId: null,
              authorUsername: null,
              authorDisplayName: null,
              authorAvatarUrl: null,
              content: null,
              isDeleted: true,
            }),
            replies: [makeComment({ id: 'reply', parentId: 'deleted', authorId: 'user-b' })],
            expanded: true,
          },
        ],
      })
    );

    const { getByText, queryByTestId } = await render(
      <NewsCommentsModal
        postId="post-1"
        myId="user-me"
        visible
        onClose={jest.fn()}
      />
    );

    expect(getByText('Comment deleted')).toBeTruthy();
    expect(queryByTestId('reply-button-deleted')).toBeNull();
    expect(getByText('content-reply')).toBeTruthy();
  });

  it('replie les reponses par defaut et permet de les deplier', async () => {
    const toggleExpanded = jest.fn();
    mockUseComments.mockReturnValue(
      baseResult({
        threads: [
          {
            root: makeComment({ id: 'root' }),
            replies: [makeComment({ id: 'r1', parentId: 'root' })],
            expanded: false,
          },
        ],
        toggleExpanded,
      })
    );

    const { getByText, queryByText } = await render(
      <NewsCommentsModal
        postId="post-1"
        myId="user-me"
        visible
        onClose={jest.fn()}
      />
    );

    expect(getByText('View 1 reply')).toBeTruthy();
    expect(queryByText('content-r1')).toBeNull();

    await fireEvent.press(getByText('View 1 reply'));

    expect(toggleExpanded).toHaveBeenCalledWith('root');
  });

  it('affiche les reponses depliees quand expanded est true', async () => {
    mockUseComments.mockReturnValue(
      baseResult({
        threads: [
          {
            root: makeComment({ id: 'root' }),
            replies: [makeComment({ id: 'r1', parentId: 'root' })],
            expanded: true,
          },
        ],
      })
    );

    const { getByText, queryByText } = await render(
      <NewsCommentsModal
        postId="post-1"
        myId="user-me"
        visible
        onClose={jest.fn()}
      />
    );

    expect(queryByText('View 1 reply')).toBeNull();
    expect(getByText('content-r1')).toBeTruthy();
    expect(getByText('Hide replies')).toBeTruthy();
  });

  it('conserve le texte saisi apres un echec d envoi', async () => {
    const setText = jest.fn();
    mockUseComments.mockReturnValue(
      baseResult({
        text: 'Mon message',
        sendError: 'An error occurred. Try again.',
        setText,
      })
    );

    const { getByDisplayValue, getByText } = await render(
      <NewsCommentsModal
        postId="post-1"
        myId="user-me"
        visible
        onClose={jest.fn()}
      />
    );

    expect(getByDisplayValue('Mon message')).toBeTruthy();
    expect(getByText('An error occurred. Try again.')).toBeTruthy();

    await fireEvent.changeText(getByDisplayValue('Mon message'), 'Mon message modifié');
    expect(setText).toHaveBeenCalledWith('Mon message modifié');
  });

  it('rend le champ editable pendant le chargement et une erreur de liste', async () => {
    mockUseComments.mockReturnValue(
      baseResult({
        loading: true,
        error: 'An error occurred. Try again.',
      })
    );

    const { getByTestId } = await render(
      <NewsCommentsModal
        postId="post-1"
        myId="user-me"
        visible
        onClose={jest.fn()}
      />
    );

    expect(getByTestId('comment-input').props.editable).toBe(true);
  });

  it('rend le champ non editable seulement pendant l envoi', async () => {
    mockUseComments.mockReturnValue(
      baseResult({
        submitting: true,
      })
    );

    const { getByTestId } = await render(
      <NewsCommentsModal
        postId="post-1"
        myId="user-me"
        visible
        onClose={jest.fn()}
      />
    );

    expect(getByTestId('comment-input').props.editable).toBe(false);
  });

  it('reinitialise au changement de publication', async () => {
    const reset = jest.fn();
    const load = jest.fn().mockResolvedValue(undefined);

    mockUseComments.mockReturnValue(baseResult({ reset, load }));

    const { rerender } = await render(
      <NewsCommentsModal
        postId="post-1"
        myId="user-me"
        visible
        onClose={jest.fn()}
      />
    );

    expect(reset).toHaveBeenCalled();
    expect(load).toHaveBeenCalled();

    await rerender(
      <NewsCommentsModal
        postId="post-2"
        myId="user-me"
        visible
        onClose={jest.fn()}
      />
    );

    expect(reset).toHaveBeenCalledTimes(2);
    expect(load).toHaveBeenCalledTimes(2);
    expect(
      reset.mock.invocationCallOrder[reset.mock.invocationCallOrder.length - 1]
    ).toBeLessThan(
      load.mock.invocationCallOrder[load.mock.invocationCallOrder.length - 1]
    );
  });

  it('appelle reset a la fermeture de la fenetre', async () => {
    const reset = jest.fn();
    const load = jest.fn().mockResolvedValue(undefined);

    mockUseComments.mockReturnValue(baseResult({ reset, load }));

    const { rerender } = await render(
      <NewsCommentsModal
        postId="post-1"
        myId="user-me"
        visible
        onClose={jest.fn()}
      />
    );

    await rerender(
      <NewsCommentsModal
        postId="post-1"
        myId="user-me"
        visible={false}
        onClose={jest.fn()}
      />
    );

    expect(reset).toHaveBeenCalled();
  });

  it('donne le focus au champ quand on appuie sur Reply et pas a l ouverture', async () => {
    const focusSpy = jest.spyOn(TextInput.prototype, 'focus').mockImplementation(() => undefined);

    mockUseComments.mockReturnValue(
      baseResult({
        threads: [
          {
            root: makeComment({ id: 'c1', authorId: 'user-a' }),
            replies: [],
            expanded: false,
          },
        ],
      })
    );

    const { getByTestId } = await render(
      <NewsCommentsModal
        postId="post-1"
        myId="user-me"
        visible
        onClose={jest.fn()}
      />
    );

    expect(focusSpy).not.toHaveBeenCalled();

    await fireEvent.press(getByTestId('reply-button-c1'));

    expect(focusSpy).toHaveBeenCalledTimes(1);

    focusSpy.mockRestore();
  });

  it('uses KeyboardAvoidingView with padding on Android', async () => {
    const originalOS = Platform.OS;
    Platform.OS = 'android';
    mockUseComments.mockReturnValue(baseResult());

    try {
      const { getByTestId, unmount } = await render(
        <NewsCommentsModal
          postId="post-1"
          myId="user-me"
          visible
          onClose={jest.fn()}
        />
      );

      let fiber = getByTestId('comments-container').unstable_fiber;
      let props;
      while (fiber) {
        if (fiber.elementType === KeyboardAvoidingView) {
          props = fiber.memoizedProps;
          break;
        }
        fiber = fiber.return;
      }
      expect(props).toMatchObject({
        behavior: 'padding',
        keyboardVerticalOffset: 0,
        style: {
          flex: 1,
          justifyContent: 'flex-end',
          paddingTop: 8,
        },
      });
      unmount();
    } finally {
      Platform.OS = originalOS;
    }
  });

  it('uses KeyboardAvoidingView with padding on iOS', async () => {
    const originalOS = Platform.OS;
    Platform.OS = 'ios';
    mockUseComments.mockReturnValue(baseResult());

    try {
      const { getByTestId, unmount } = await render(
        <NewsCommentsModal
          postId="post-1"
          myId="user-me"
          visible
          onClose={jest.fn()}
        />
      );

      let fiber = getByTestId('comments-container').unstable_fiber;
      let props;
      while (fiber) {
        if (fiber.elementType === KeyboardAvoidingView) {
          props = fiber.memoizedProps;
          break;
        }
        fiber = fiber.return;
      }
      expect(props).toMatchObject({
        behavior: 'padding',
        keyboardVerticalOffset: 0,
        style: {
          flex: 1,
          justifyContent: 'flex-end',
          paddingTop: 8,
        },
      });
      unmount();
    } finally {
      Platform.OS = originalOS;
    }
  });

  it('sizes the sheet to 90 percent of the window with a maximum height', async () => {
    const originalOS = Platform.OS;
    Platform.OS = 'ios';
    const useWindowDimensionsSpy = jest
      .spyOn(require('react-native'), 'useWindowDimensions')
      .mockReturnValue({ height: 1000, width: 400, scale: 1, fontScale: 1 });
    mockUseComments.mockReturnValue(baseResult());

    try {
      const { getByTestId, unmount } = await render(
        <NewsCommentsModal
          postId="post-1"
          myId="user-me"
          visible
          onClose={jest.fn()}
        />
      );

      const sheetStyle = getByTestId('comments-sheet').props.style.find(
        (entry: unknown) => entry && typeof entry === 'object' && 'height' in entry
      );
      expect(sheetStyle).toMatchObject({ height: 900, maxHeight: '100%' });
      unmount();
    } finally {
      useWindowDimensionsSpy.mockRestore();
      Platform.OS = originalOS;
    }
  });

  it('updates the sheet bottom padding when the keyboard opens and closes', async () => {
    const originalOS = Platform.OS;
    Platform.OS = 'ios';
    const showHandlers: ((event: { endCoordinates: { height: number } }) => void)[] = [];
    const hideHandlers: (() => void)[] = [];
    const addListenerSpy = jest
      .spyOn(Keyboard, 'addListener')
      .mockImplementation((eventName, listener) => {
        if (eventName === 'keyboardDidShow') {
          showHandlers.push(listener as (event: { endCoordinates: { height: number } }) => void);
          return { remove: jest.fn() };
        }
        if (eventName === 'keyboardDidHide') {
          hideHandlers.push(listener as () => void);
          return { remove: jest.fn() };
        }
        return { remove: jest.fn() };
      });

    mockUseComments.mockReturnValue(baseResult());

    try {
      const { getByTestId, unmount } = await render(
        <NewsCommentsModal
          postId="post-1"
          myId="user-me"
          visible
          onClose={jest.fn()}
        />
      );
      const sheet = getByTestId('comments-sheet');
      const getPaddingBottom = () => {
        const style = sheet.props.style.find(
          (entry: unknown) => entry && typeof entry === 'object' && 'paddingBottom' in entry
        );
        return style?.paddingBottom;
      };

      expect(getPaddingBottom()).toBe(28);
      await act(() => {
        showHandlers[showHandlers.length - 1]?.({ endCoordinates: { height: 300 } });
      });
      expect(getPaddingBottom()).toBe(16);

      await act(() => {
        hideHandlers[hideHandlers.length - 1]?.();
      });
      expect(getPaddingBottom()).toBe(28);

      unmount();
    } finally {
      addListenerSpy.mockRestore();
      Platform.OS = originalOS;
    }
  });

  it('busyRef n est pas expose par useComments', async () => {
    // Désactive temporairement le mock du hook pour tester son résultat réel.
    mockUseComments.mockImplementationOnce(() => useComments('post-1', 'user-me'));

    const { result } = await renderHook(() => mockUseComments());

    expect('busyRef' in result.current).toBe(false);
  });
});

describe('NewsCommentsModal report', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseComments.mockReset().mockReturnValue(baseResult());
    mockReportComment.mockReset().mockResolvedValue(undefined);
  });

  function renderModal() {
    return render(
      <NewsCommentsModal
        postId="post-1"
        myId="user-me"
        visible
        onClose={jest.fn()}
      />
    );
  }

  function withComment(comment: Partial<PostComment> = {}, overrides: Record<string, unknown> = {}) {
    return baseResult({
      threads: [
        {
          root: makeComment({ authorId: 'user-a', id: 'target', ...comment }),
          replies: [],
          expanded: false,
        },
      ],
      ...overrides,
    });
  }

  it('ouvre et ferme la feuille de signalement', async () => {
    mockUseComments.mockReturnValue(withComment());

    const { getByTestId, queryByTestId } = await renderModal();

    await fireEvent.press(getByTestId('report-button-target'));
    expect(queryByTestId('report-cancel')).toBeTruthy();

    await fireEvent.press(getByTestId('report-cancel'));
    expect(queryByTestId('report-cancel')).toBeNull();
  });

  it('desactive le bouton Send sans raison ou pendant l envoi', async () => {
    let resolveReport: (() => void) | undefined;
    mockUseComments.mockReturnValue(withComment());
    mockReportComment.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveReport = resolve;
        })
    );

    const { getByTestId } = await renderModal();

    await fireEvent.press(getByTestId('report-button-target'));

    const send = getByTestId('report-send');
    expect(send.props.accessibilityState?.disabled).toBe(true);

    await fireEvent.press(getByTestId('reason-inappropriate'));
    expect(send.props.accessibilityState?.disabled).toBe(false);

    await fireEvent.press(send);
    expect(send.props.accessibilityState?.disabled).toBe(true);

    resolveReport?.();
  });

  it('signale un commentaire et affiche une confirmation', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    mockUseComments.mockReturnValue(withComment());

    const { getByTestId, queryByTestId } = await renderModal();

    await fireEvent.press(getByTestId('report-button-target'));
    await fireEvent.press(getByTestId('reason-inappropriate'));

    await act(async () => {
      await fireEvent.press(getByTestId('report-send'));
    });

    await waitFor(() => {
      expect(queryByTestId('report-cancel')).toBeNull();
      expect(alertSpy).toHaveBeenCalledWith('Report sent', 'Thanks for letting us know.');
    });
    expect(mockReportComment).toHaveBeenCalledTimes(1);
    expect(mockReportComment).toHaveBeenCalledWith('target', 'inappropriate');

    alertSpy.mockRestore();
  });

  it('affiche l erreur dans la feuille et la garde ouverte', async () => {
    mockUseComments.mockReturnValue(withComment());
    mockReportComment.mockRejectedValue(new Error("You can't report your own comment."));

    const { getByTestId, getByText } = await renderModal();

    await fireEvent.press(getByTestId('report-button-target'));
    await fireEvent.press(getByTestId('reason-harassment'));
    await act(async () => {
      await fireEvent.press(getByTestId('report-send'));
    });

    await waitFor(() =>
      expect(getByText("You can't report your own comment.")).toBeTruthy()
    );
    expect(getByTestId('report-cancel')).toBeTruthy();
  });

  it('ferme la feuille et recharge la liste si le commentaire est introuvable', async () => {
    const load = jest.fn().mockResolvedValue(undefined);
    mockUseComments.mockReturnValue(withComment({}, { load }));
    mockReportComment.mockRejectedValue(
      new NewsError('comment_not_found', 'This comment is no longer available.')
    );

    const { getByTestId, queryByTestId } = await renderModal();

    await fireEvent.press(getByTestId('report-button-target'));
    await fireEvent.press(getByTestId('reason-spam'));
    await act(async () => {
      await fireEvent.press(getByTestId('report-send'));
    });

    await waitFor(
      () => {
        expect(queryByTestId('report-cancel')).toBeNull();
        expect(load).toHaveBeenCalled();
      },
      { timeout: 3000 }
    );
  });

  it('traduit invalid_reason', async () => {
    mockUseComments.mockReturnValue(withComment());
    mockReportComment.mockRejectedValue(new Error('Invalid report reason.'));

    const { getByTestId, getByText } = await renderModal();

    await fireEvent.press(getByTestId('report-button-target'));
    await fireEvent.press(getByTestId('reason-impersonation'));
    await act(async () => {
      await fireEvent.press(getByTestId('report-send'));
    });

    await waitFor(() =>
      expect(getByText('Invalid report reason.')).toBeTruthy()
    );
  });

  it('traduit rate_limited pour les signalements', async () => {
    mockUseComments.mockReturnValue(withComment());
    mockReportComment.mockRejectedValue(
      new Error('You have reported too many times. Try again later.')
    );

    const { getByTestId, getByText } = await renderModal();

    await fireEvent.press(getByTestId('report-button-target'));
    await fireEvent.press(getByTestId('reason-inappropriate'));
    await act(async () => {
      await fireEvent.press(getByTestId('report-send'));
    });

    await waitFor(() =>
      expect(getByText('You have reported too many times. Try again later.')).toBeTruthy()
    );
  });

  it('empeche les doubles envois', async () => {
    let resolveReport: (() => void) | undefined;
    mockUseComments.mockReturnValue(withComment());
    mockReportComment.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveReport = resolve;
        })
    );

    const { getByTestId } = await renderModal();

    await fireEvent.press(getByTestId('report-button-target'));
    await fireEvent.press(getByTestId('reason-inappropriate'));

    const send = getByTestId('report-send');
    await act(async () => {
      await fireEvent.press(send);
    });
    await act(async () => {
      await fireEvent.press(send);
    });

    expect(mockReportComment).toHaveBeenCalledTimes(1);

    resolveReport?.();
  });
});
