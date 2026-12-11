import { renderHook, waitFor } from '@testing-library/react-native';

const mockCreateAudioPlayer = jest.fn((..._args: unknown[]) => ({
  play: jest.fn(),
  pause: jest.fn(),
  remove: jest.fn(),
  loop: false,
}));

jest.mock('expo-audio', () => ({
  useAudioPlayer: jest.fn(() => ({
    play: jest.fn(),
    pause: jest.fn(),
    seekTo: jest.fn(),
    replace: jest.fn(),
  })),
  useAudioPlayerStatus: jest.fn(() => ({
    playing: false,
    currentTime: 0,
    duration: 0,
    isLoaded: true,
  })),
  useAudioRecorder: jest.fn(() => ({
    record: jest.fn(),
    stop: jest.fn().mockResolvedValue(undefined),
    prepareToRecordAsync: jest.fn().mockResolvedValue(undefined),
    uri: 'file:///test.m4a',
    currentTime: 0,
    isRecording: false,
  })),
  useAudioRecorderState: jest.fn(() => ({
    isRecording: false,
    durationMillis: 0,
  })),
  getRecordingPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }),
  requestRecordingPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }),
  createAudioPlayer: (...args: unknown[]) => mockCreateAudioPlayer(...args),
  AudioModule: {
    requestRecordingPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }),
    getRecordingPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }),
    setAudioModeAsync: jest.fn().mockResolvedValue(undefined),
  },
  RecordingPresets: {
    HIGH_QUALITY: { extension: '.m4a' },
  },
}));

import { useCallRingtone } from '@/features/calls/hooks/useCallRingtone';

describe('useCallRingtone', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('crée un player audio différent selon le rôle', async () => {
    const { unmount: unmountCaller } = await renderHook(() =>
      useCallRingtone({ isCaller: true, callStatus: 'ringing' })
    );

    expect(mockCreateAudioPlayer).toHaveBeenCalledTimes(1);
    const callerPlayer = mockCreateAudioPlayer.mock.results[0].value;

    await unmountCaller();
    jest.clearAllMocks();

    await renderHook(() =>
      useCallRingtone({ isCaller: false, callStatus: 'ringing' })
    );

    expect(mockCreateAudioPlayer).toHaveBeenCalledTimes(1);
    const calleePlayer = mockCreateAudioPlayer.mock.results[0].value;

    expect(callerPlayer).not.toBe(calleePlayer);
  });

  it('joue la sonnerie pendant ringing et arrête quand le statut change', async () => {
    const { result, rerender } = await renderHook(
      ({ status }: { status: string }) =>
        useCallRingtone({ isCaller: true, callStatus: status }),
      { initialProps: { status: 'ringing' } }
    );

    await waitFor(() => {
      expect(mockCreateAudioPlayer).toHaveBeenCalled();
    });

    const player = mockCreateAudioPlayer.mock.results[0].value;
    expect(player.play).toHaveBeenCalled();

    await rerender({ status: 'accepted' });
    result.current.stop();

    expect(player.pause).toHaveBeenCalled();
  });

  it('nettoie le player au démontage', async () => {
    const { unmount } = await renderHook(() =>
      useCallRingtone({ isCaller: true, callStatus: 'ringing' })
    );

    await waitFor(() => {
      expect(mockCreateAudioPlayer).toHaveBeenCalled();
    });

    const player = mockCreateAudioPlayer.mock.results[0].value;

    await unmount();

    expect(player.pause).toHaveBeenCalled();
    expect(player.remove).toHaveBeenCalled();
  });
});
