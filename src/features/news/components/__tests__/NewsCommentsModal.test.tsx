import React from 'react';
import { Alert } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import type { PostComment } from '@/services/news.service';

const mockUseComments = jest.fn();

jest.mock('@/features/news/hooks/useComments', () => ({
  useComments: (...args: unknown[]) => mockUseComments(...args),
  MAX_COMMENT_LENGTH: 2000,
}));

import NewsCommentsModal from '@/features/news/components/NewsCommentsModal';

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

    expect(getByText('Aucun commentaire. Sois le premier !')).toBeTruthy();
  });

  it('affiche l erreur et permet de reessayer', async () => {
    const load = jest.fn().mockResolvedValue(undefined);
    mockUseComments.mockReturnValue(
      baseResult({ error: 'Une erreur est survenue. Réessaie.', load })
    );

    const { getByText } = await render(
      <NewsCommentsModal
        postId="post-1"
        myId="user-me"
        visible
        onClose={jest.fn()}
      />
    );

    expect(getByText('Une erreur est survenue. Réessaie.')).toBeTruthy();

    await fireEvent.press(getByText('Réessayer'));

    expect(load).toHaveBeenCalledTimes(2);
  });

  it('montre le bouton Repondre sur tous les commentaires non supprimes', async () => {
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
    expect(getByTestId('reply-button-other')).toBeTruthy();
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
      'Supprimer le commentaire',
      'Cette action est irréversible.',
      expect.any(Array)
    );

    const buttons = alertSpy.mock.calls[0]?.[2] ?? [];
    const confirm = buttons.find((button) => button.text === 'Supprimer');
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

    expect(getByText('Réponse à Alice')).toBeTruthy();

    await fireEvent.press(getByLabelText('Annuler la réponse'));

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

    expect(getByText('Commentaire supprimé')).toBeTruthy();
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

    expect(getByText('Voir 1 réponse')).toBeTruthy();
    expect(queryByText('content-r1')).toBeNull();

    await fireEvent.press(getByText('Voir 1 réponse'));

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

    expect(queryByText('Voir 1 réponse')).toBeNull();
    expect(getByText('content-r1')).toBeTruthy();
    expect(getByText('Masquer les réponses')).toBeTruthy();
  });

  it('conserve le texte saisi apres un echec d envoi', async () => {
    const setText = jest.fn();
    mockUseComments.mockReturnValue(
      baseResult({
        text: 'Mon message',
        sendError: 'Impossible d envoyer. Réessaie.',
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
    expect(getByText('Impossible d envoyer. Réessaie.')).toBeTruthy();

    await fireEvent.changeText(getByDisplayValue('Mon message'), 'Mon message modifié');
    expect(setText).toHaveBeenCalledWith('Mon message modifié');
  });

  it('rend le champ editable pendant le chargement et une erreur de liste', async () => {
    mockUseComments.mockReturnValue(
      baseResult({
        loading: true,
        error: 'Une erreur est survenue. Réessaie.',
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
});
