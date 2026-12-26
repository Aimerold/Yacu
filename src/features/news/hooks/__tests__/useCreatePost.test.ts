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

const mockCreatePost = jest.fn();
const mockGetNewsErrorMessage = jest.fn();

jest.mock('@/services/news.service', () => ({
  createPost: (...args: unknown[]) => mockCreatePost(...args),
  getNewsErrorMessage: (error: unknown) => mockGetNewsErrorMessage(error),
}));

jest.mock('@/lib/supabase', () => ({
  supabase: {},
}));

describe('useCreatePost submit', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCreatePost.mockReset().mockResolvedValue(undefined);
    mockGetNewsErrorMessage
      .mockReset()
      .mockReturnValue('An error occurred. Try again.');
  });

  it('ne compte qu un seul submit si deux appels sont declenches ensemble', async () => {
    jest.useFakeTimers();

    mockCreatePost.mockImplementationOnce(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      return undefined;
    });

    const { result } = await renderHook(() => useCreatePost(jest.fn()));

    await act(async () => {
      result.current.setContent('Bonjour');
    });

    const first = act(async () => {
      await result.current.submit();
    });

    await act(async () => {
      await result.current.submit();
    });

    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    await first;

    expect(mockCreatePost).toHaveBeenCalledTimes(1);
    expect(result.current.content).toBe('');
    jest.useRealTimers();
  });

  it('garde le contenu vide et error vide si onSuccess echoue', async () => {
    const onSuccess = jest.fn().mockRejectedValue(new Error('refresh failed'));

    const { result } = await renderHook(() => useCreatePost(onSuccess));

    await act(async () => {
      result.current.setContent('Bonjour');
    });

    await act(async () => {
      await result.current.submit();
    });

    expect(mockCreatePost).toHaveBeenCalledTimes(1);
    expect(result.current.content).toBe('');
    expect(result.current.error).toBe('');
    expect(result.current.image).toBeNull();
  });

  it('affiche une erreur et garde le contenu si createPost echoue', async () => {
    mockCreatePost.mockRejectedValueOnce(new Error('network'));

    const { result } = await renderHook(() => useCreatePost(jest.fn()));

    await act(async () => {
      result.current.setContent('Bonjour');
    });

    await act(async () => {
      await result.current.submit();
    });

    expect(mockCreatePost).toHaveBeenCalledTimes(1);
    expect(result.current.content).toBe('Bonjour');
    expect(result.current.error).toBe('An error occurred. Try again.');
  });
});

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
