import React from 'react';
import { render } from '@testing-library/react-native';
import NewsComposer from '@/features/news/components/NewsComposer';
import type { PreparedImage } from '@/services/media.service';

function makeImage(width: number, height: number): PreparedImage {
  return {
    uri: 'file:///test.jpg',
    base64: 'abc',
    width,
    height,
  };
}

function renderComposer(image: PreparedImage | null) {
  return render(
    <NewsComposer
      content=""
      image={image}
      submitting={false}
      error=""
      onChangeText={jest.fn()}
      onPickImage={jest.fn()}
      onRemoveImage={jest.fn()}
      onSubmit={jest.fn()}
    />
  );
}

describe('NewsComposer preview', () => {
  it('shows the whole photo with resizeMode contain and dimensions respecting aspect ratio', async () => {
    const { getByLabelText } = await renderComposer(makeImage(400, 200));

    const preview = getByLabelText('Aperçu de la photo');
    expect(preview.props.resizeMode).toBe('contain');
    expect(preview.props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ width: 160, height: 80 })])
    );
  });

  it('uses portrait dimensions without cropping', async () => {
    const { getByLabelText } = await renderComposer(makeImage(200, 400));

    const preview = getByLabelText('Aperçu de la photo');
    expect(preview.props.resizeMode).toBe('contain');
    expect(preview.props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ width: 60, height: 120 })])
    );
  });

  it('falls back to a square placeholder when no image is provided', async () => {
    const { queryByLabelText } = await renderComposer(null);

    expect(queryByLabelText('Aperçu de la photo')).toBeNull();
  });
});
