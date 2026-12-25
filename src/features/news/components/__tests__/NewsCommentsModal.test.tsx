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
  return {
    id: 'comment-1',
    postId: 'post-1',
    authorId: 'user-a',
    authorUsername: 'alice',
    authorDisplayName: 'Alice',
    authorAvatarUrl: null,
    content: 'Super post !',
    createdAt: '2024-01-01T00:00:00Z',
    ...overrides,
  };
}

function baseResult(overrides: Record<string, unknown> = {}) {
  return {
    comments: [] as PostComment[],
    loading: false,
    loadingMore: false,
    hasMore: false,
    error: '',
    submitting: false,
    postGone: false,
    text: '',
    sendError: '',
    setText: jest.fn(),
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
        postAuthorId="user-author"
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
        postAuthorId="user-author"
        myId="user-me"
        visible
        onClose={jest.fn()}
      />
    );

    expect(getByText('Une erreur est survenue. Réessaie.')).toBeTruthy();

    await fireEvent.press(getByText('Réessayer'));

    expect(load).toHaveBeenCalledTimes(2);
  });

  it('montre le bouton de suppression pour mes commentaires', async () => {
    mockUseComments.mockReturnValue(
      baseResult({
        comments: [makeComment({ authorId: 'user-me' })],
      })
    );

    const { getByLabelText } = await render(
      <NewsCommentsModal
        postId="post-1"
        postAuthorId="user-author"
        myId="user-me"
        visible
        onClose={jest.fn()}
      />
    );

    expect(getByLabelText('Supprimer le commentaire de Alice')).toBeTruthy();
  });

  it('montre le bouton de suppression pour les commentaires sur ma publication', async () => {
    mockUseComments.mockReturnValue(
      baseResult({
        comments: [makeComment({ authorId: 'user-a' })],
      })
    );

    const { getByLabelText } = await render(
      <NewsCommentsModal
        postId="post-1"
        postAuthorId="user-me"
        myId="user-me"
        visible
        onClose={jest.fn()}
      />
    );

    expect(getByLabelText('Supprimer le commentaire de Alice')).toBeTruthy();
  });

  it('cache le bouton de suppression pour les commentaires des autres', async () => {
    mockUseComments.mockReturnValue(
      baseResult({
        comments: [makeComment({ authorId: 'user-a' })],
      })
    );

    const { queryByLabelText } = await render(
      <NewsCommentsModal
        postId="post-1"
        postAuthorId="user-author"
        myId="user-me"
        visible
        onClose={jest.fn()}
      />
    );

    expect(queryByLabelText('Supprimer le commentaire de Alice')).toBeNull();
  });

  it('demande une confirmation avant de supprimer', async () => {
    const remove = jest.fn().mockResolvedValue(undefined);
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);

    mockUseComments.mockReturnValue(
      baseResult({
        comments: [makeComment({ authorId: 'user-me' })],
        remove,
      })
    );

    const { getByLabelText } = await render(
      <NewsCommentsModal
        postId="post-1"
        postAuthorId="user-author"
        myId="user-me"
        visible
        onClose={jest.fn()}
      />
    );

    await fireEvent.press(getByLabelText('Supprimer le commentaire de Alice'));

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
        postAuthorId="user-author"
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
        postAuthorId="user-author"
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
        postAuthorId="user-author"
        myId="user-me"
        visible
        onClose={jest.fn()}
      />
    );

    expect(getByTestId('comment-input').props.editable).toBe(false);
  });
});
