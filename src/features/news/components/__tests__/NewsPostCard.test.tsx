import React from 'react';
import { render, fireEvent, waitFor, act } from '@testing-library/react-native';
import { Alert } from 'react-native';
import NewsPostCard from '@/features/news/components/NewsPostCard';
import type { FeedPost } from '@/services/news.service';
import { reportPost } from '@/services/news.service';

function makePost(overrides: Partial<FeedPost> = {}): FeedPost {
  return {
    id: 'post-1',
    authorId: 'user-other',
    authorUsername: 'alice',
    authorDisplayName: 'Alice',
    authorAvatarUrl: null,
    content: 'Hello',
    imagePath: null,
    imageUrl: null,
    visibility: 'public',
    createdAt: new Date().toISOString(),
    reactionCount: 0,
    commentCount: 0,
    reactedByMe: false,
    ...overrides,
  };
}

jest.mock('@/services/news.service', () => ({
  reportPost: jest.fn().mockResolvedValue(undefined),
}));

describe('NewsPostCard image display', () => {
  it('uses resizeMode contain and computes height from real aspect ratio', async () => {
    const post = makePost({ imageUrl: 'https://example.com/photo.jpg' });
    const { getByLabelText } = await render(
      <NewsPostCard
        post={post}
        myId={null}
        onLike={jest.fn()}
        onDelete={jest.fn()}
      />
    );

    const image = getByLabelText('Post photo');
    expect(image.props.resizeMode).toBe('contain');

    expect(image.props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ aspectRatio: 1 })])
    );

    const container = image.parent!;
    await fireEvent(container, 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 0 } },
    });

    await fireEvent(image, 'load', {
      nativeEvent: { source: { width: 800, height: 400 } },
    });

    expect(image.props.style).toEqual(
      expect.arrayContaining([{ height: 200 }])
    );
  });

  it('caps the image height at 480 px for tall photos', async () => {
    const post = makePost({ imageUrl: 'https://example.com/tall.jpg' });
    const { getByLabelText } = await render(
      <NewsPostCard
        post={post}
        myId={null}
        onLike={jest.fn()}
        onDelete={jest.fn()}
      />
    );

    const image = getByLabelText('Post photo');
    const container = image.parent!;
    await fireEvent(container, 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 0 } },
    });

    await fireEvent(image, 'load', {
      nativeEvent: { source: { width: 400, height: 1200 } },
    });

    expect(image.props.style).toEqual(
      expect.arrayContaining([{ height: 480 }])
    );
  });

  it('keeps the existing error placeholder when loading fails', async () => {
    const post = makePost({ imageUrl: 'https://example.com/bad.jpg' });
    const { getByLabelText, queryByLabelText, getByText } = await render(
      <NewsPostCard
        post={post}
        myId={null}
        onLike={jest.fn()}
        onDelete={jest.fn()}
      />
    );

    const image = getByLabelText('Post photo');
    await fireEvent(image, 'error');

    expect(queryByLabelText('Post photo')).toBeNull();
    expect(getByText('Image unavailable')).toBeTruthy();
  });
});

describe('NewsPostCard interaction', () => {
  it('ouvre les commentaires quand on appuie sur le compteur', async () => {
    const onOpenComments = jest.fn();
    const post = makePost({ commentCount: 5 });

    const { getByLabelText } = await render(
      <NewsPostCard
        post={post}
        myId={null}
        onLike={jest.fn()}
        onDelete={jest.fn()}
        onOpenComments={onOpenComments}
      />
    );

    await fireEvent.press(getByLabelText('Open comments'));

    expect(onOpenComments).toHaveBeenCalledTimes(1);
  });

  it('affiche le message d erreur si le J aime echoue', async () => {
    jest.useFakeTimers();
    const onLike = jest.fn().mockRejectedValue(new Error('Unable to update the reaction. Try again.'));
    const post = makePost();

    const { getByLabelText, getByText } = await render(
      <NewsPostCard
        post={post}
        myId={null}
        onLike={onLike}
        onDelete={jest.fn()}
      />
    );

    await fireEvent.press(getByLabelText('Like'));

    await waitFor(() => {
      expect(getByText('Unable to update the reaction. Try again.')).toBeTruthy();
    });

    jest.useRealTimers();
  });

  it('affiche le message d erreur si la suppression echoue', async () => {
    jest.useFakeTimers();
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const onDelete = jest.fn().mockRejectedValue(new Error('Unable to delete the post. Try again.'));
    const post = makePost({ authorId: 'user-me' });

    const { getByLabelText, getByText } = await render(
      <NewsPostCard
        post={post}
        myId="user-me"
        onLike={jest.fn()}
        onDelete={onDelete}
      />
    );

    await fireEvent.press(getByLabelText('Delete'));

    const buttons = alertSpy.mock.calls[0]?.[2] ?? [];
    const confirm = buttons.find((button) => button.text === 'Delete');
    expect(confirm).toBeDefined();

    await act(async () => {
      confirm?.onPress?.();
    });

    await waitFor(() => {
      expect(getByText('Unable to delete the post. Try again.')).toBeTruthy();
    });

    alertSpy.mockRestore();
    jest.useRealTimers();
  });
});

describe('NewsPostCard reporting', () => {
  it('proposes all report reasons including Other', async () => {
    const post = makePost();
    const { getByLabelText, getByText } = await render(
      <NewsPostCard
        post={post}
        myId="user-me"
        onLike={jest.fn()}
        onDelete={jest.fn()}
      />
    );

    await fireEvent.press(getByLabelText('Report'));

    expect(getByText('Spam or advertising')).toBeTruthy();
    expect(getByText('Harassment or threats')).toBeTruthy();
    expect(getByText('Inappropriate content')).toBeTruthy();
    expect(getByText('Impersonation')).toBeTruthy();
    expect(getByText('Other')).toBeTruthy();
  });

  it('sends a report with reason other', async () => {
    jest.useFakeTimers();
    const mockedReportPost = reportPost as jest.MockedFunction<typeof reportPost>;
    mockedReportPost.mockResolvedValue(undefined);
    const post = makePost();

    const { getByLabelText, getByText } = await render(
      <NewsPostCard
        post={post}
        myId="user-me"
        onLike={jest.fn()}
        onDelete={jest.fn()}
      />
    );

    await fireEvent.press(getByLabelText('Report'));
    await fireEvent.press(getByText('Other'));
    await fireEvent.press(getByText('Send'));

    await waitFor(() => {
      expect(mockedReportPost).toHaveBeenCalledWith(post.id, 'other');
    });

    jest.useRealTimers();
  });
});
