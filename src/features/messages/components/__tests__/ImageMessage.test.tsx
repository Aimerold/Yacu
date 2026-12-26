import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { Image } from 'react-native';

jest.mock('@/services/media.service', () => ({
  getSignedImageUrl: jest.fn().mockResolvedValue('https://signed.example.com/photo.jpg'),
}));

import ImageMessage from '@/features/messages/components/ImageMessage';

describe('ImageMessage', () => {
  let getSizeMock: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    getSizeMock = jest.fn();
    jest.spyOn(Image, 'getSize').mockImplementation(getSizeMock);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  function mockImageSize(width: number, height: number) {
    getSizeMock.mockImplementation(
      (_uri: string, onSuccess: (w: number, h: number) => void) => {
        onSuccess(width, height);
      }
    );
  }

  it('affiche un indicateur de chargement pendant la lecture des dimensions', async () => {
    getSizeMock.mockImplementation(() => {
      // Ne jamais appeler le callback pour simuler le chargement.
    });

    const { getByTestId, queryByTestId } = await render(
      <ImageMessage
        mediaPath="conv-1/user-me/photo.jpg"
        onOpen={jest.fn()}
      />
    );

    await waitFor(() => expect(getByTestId('image-message-placeholder')).toBeTruthy());
    expect(queryByTestId('image-message-image')).toBeNull();
  });

  it('affiche la photo en entier avec resizeMode contain pour une image paysage', async () => {
    mockImageSize(800, 400);

    const { getByTestId } = await render(
      <ImageMessage
        mediaPath="conv-1/user-me/photo.jpg"
        onOpen={jest.fn()}
      />
    );

    const image = await waitFor(() => getByTestId('image-message-image'));

    expect(image.props.resizeMode).toBe('contain');
    expect(image.props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ width: 220, height: 110 })])
    );
  });

  it('affiche la photo en entier avec resizeMode contain pour une image portrait', async () => {
    mockImageSize(400, 800);

    const { getByTestId } = await render(
      <ImageMessage
        mediaPath="conv-1/user-me/photo.jpg"
        onOpen={jest.fn()}
      />
    );

    const image = await waitFor(() => getByTestId('image-message-image'));

    expect(image.props.resizeMode).toBe('contain');
    expect(image.props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ width: 140, height: 280 })])
    );
  });

  it('affiche une photo carree a 220x220 sans deformation', async () => {
    mockImageSize(600, 600);

    const { getByTestId } = await render(
      <ImageMessage
        mediaPath="conv-1/user-me/photo.jpg"
        onOpen={jest.fn()}
      />
    );

    const image = await waitFor(() => getByTestId('image-message-image'));

    expect(image.props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ width: 220, height: 220 })])
    );
  });

  it('limite la hauteur des photos tres longues', async () => {
    mockImageSize(100, 1000);

    const { getByTestId } = await render(
      <ImageMessage
        mediaPath="conv-1/user-me/photo.jpg"
        onOpen={jest.fn()}
      />
    );

    const image = await waitFor(() => getByTestId('image-message-image'));

    expect(image.props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ width: 28, height: 280 })])
    );
  });

  it('affiche le placeholder d erreur si les dimensions ne peuvent pas etre lues', async () => {
    getSizeMock.mockImplementation(
      (_uri: string, _onSuccess: unknown, onError: () => void) => {
        onError();
      }
    );

    const { getByText, queryByTestId } = await render(
      <ImageMessage
        mediaPath="conv-1/user-me/photo.jpg"
        onOpen={jest.fn()}
      />
    );

    await waitFor(() => expect(getByText('Image unavailable')).toBeTruthy());
    expect(queryByTestId('image-message-image')).toBeNull();
  });

  it('appelle onOpen quand on touche la photo', async () => {
    mockImageSize(600, 600);
    const onOpen = jest.fn();

    const { getByTestId } = await render(
      <ImageMessage
        mediaPath="conv-1/user-me/photo.jpg"
        onOpen={onOpen}
      />
    );

    const image = await waitFor(() => getByTestId('image-message-image'));
    fireEvent.press(image);

    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('appelle onLongPress au long press', async () => {
    mockImageSize(600, 600);
    const onLongPress = jest.fn();

    const { getByTestId } = await render(
      <ImageMessage
        mediaPath="conv-1/user-me/photo.jpg"
        onOpen={jest.fn()}
        onLongPress={onLongPress}
      />
    );

    const image = await waitFor(() => getByTestId('image-message-image'));
    fireEvent(image, 'longPress');

    expect(onLongPress).toHaveBeenCalledTimes(1);
  });

  it('utilise l URI locale directement sans demander d URL signee', async () => {
    mockImageSize(600, 600);
    const { getSignedImageUrl } = jest.requireMock('@/services/media.service');

    const { getByTestId } = await render(
      <ImageMessage
        mediaPath="conv-1/user-me/photo.jpg"
        localUri="file:///local/photo.jpg"
        onOpen={jest.fn()}
      />
    );

    await waitFor(() => expect(getByTestId('image-message-image')).toBeTruthy());
    expect(getSignedImageUrl).not.toHaveBeenCalled();
  });
});
