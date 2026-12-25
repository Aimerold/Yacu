import { renderHook, act } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import { useCreatePost } from '@/features/news/hooks/useCreatePost';

jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: jest
    .fn()
    .mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///library.jpg', width: 100, height: 100 }],
    }),
  launchCameraAsync: jest
    .fn()
    .mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///camera.jpg', width: 100, height: 100 }],
    }),
  requestCameraPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }),
}));

jest.mock('expo-image-manipulator', () => ({
  ImageManipulator: {
    manipulate: jest.fn(() => ({
      renderAsync: jest.fn().mockResolvedValue({
        saveAsync: jest
          .fn()
          .mockResolvedValue({
            uri: 'file:///prepared.jpg',
            base64: 'abc',
            width: 100,
            height: 100,
          }),
      }),
    })),
  },
  SaveFormat: { JPEG: 'jpeg' },
}));

jest.mock('@/services/news.service', () => ({
  createPost: jest.fn().mockResolvedValue(undefined),
  getNewsErrorMessage: jest.fn(() => 'Erreur'),
}));

jest.mock('@/lib/supabase', () => ({
  supabase: {},
}));

describe('useCreatePost image picker', () => {
  it('does not enable allowsEditing or an imposed aspect from the library', async () => {
    const { result } = await renderHook(() => useCreatePost(jest.fn()));

    expect(result.current).toBeDefined();

    await act(async () => {
      await result.current.pickImage('library', jest.fn());
    });

    expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalled();
    const options = (ImagePicker.launchImageLibraryAsync as jest.Mock).mock
      .calls[0][0];
    expect(options.allowsEditing).not.toBe(true);
    expect(options.aspect).toBeUndefined();
  });

  it('does not enable allowsEditing or an imposed aspect from the camera', async () => {
    const { result } = await renderHook(() => useCreatePost(jest.fn()));

    expect(result.current).toBeDefined();

    await act(async () => {
      await result.current.pickImage('camera', jest.fn());
    });

    expect(ImagePicker.launchCameraAsync).toHaveBeenCalled();
    const options = (ImagePicker.launchCameraAsync as jest.Mock).mock
      .calls[0][0];
    expect(options.allowsEditing).not.toBe(true);
    expect(options.aspect).toBeUndefined();
  });
});
