import { renderHook, act, waitFor } from '@testing-library/react-native';
import { AudioSession } from '@livekit/react-native';
import {
  getCameraPermissionsAsync,
  requestCameraPermissionsAsync,
} from 'expo-image-picker';
import {
  getRecordingPermissionsAsync,
  requestRecordingPermissionsAsync,
} from 'expo-audio';
import { LocalVideoTrack, Room, RoomEvent } from 'livekit-client';
import { Platform } from 'react-native';

const originalPlatformOs = Platform.OS;

jest.mock('@/services/livekit.service', () => ({
  getLiveKitConnection: jest.fn().mockResolvedValue({
    url: 'wss://example.com',
    token: 'token',
    room: 'room',
  }),
}));

jest.mock('expo-image-picker', () => ({
  getCameraPermissionsAsync: jest.fn(),
  requestCameraPermissionsAsync: jest.fn(),
}));

import { getLiveKitConnection } from '@/services/livekit.service';
import { useLiveKitRoom } from '@/features/calls/hooks/useLiveKitRoom';

type MockRoom = {
  state: string;
  connect: jest.Mock;
  disconnect: jest.Mock;
  localParticipant: {
    setMicrophoneEnabled: jest.Mock;
    setCameraEnabled: jest.Mock;
    getTrackPublication: jest.Mock;
  };
  remoteParticipants: Map<string, unknown>;
  on: jest.Mock;
  off: jest.Mock;
};

describe('useLiveKitRoom', () => {
  let mockRoom: MockRoom;
  let eventHandlers: Map<string, ((...args: unknown[]) => void)[]>;

  beforeEach(() => {
    jest.clearAllMocks();
    eventHandlers = new Map();

    Object.defineProperty(Platform, 'OS', {
      value: 'android',
      configurable: true,
    });

    mockRoom = {
      state: 'disconnected',
      connect: jest.fn().mockResolvedValue(undefined),
      disconnect: jest.fn().mockResolvedValue(undefined),
      localParticipant: {
        setMicrophoneEnabled: jest.fn().mockResolvedValue(undefined),
        setCameraEnabled: jest.fn().mockResolvedValue(undefined),
        getTrackPublication: jest.fn().mockReturnValue(undefined),
      },
      remoteParticipants: new Map(),
      on: jest.fn((event: string, handler: (...args: unknown[]) => void) => {
        const handlers = eventHandlers.get(event) ?? [];
        handlers.push(handler);
        eventHandlers.set(event, handlers);
      }),
      off: jest.fn((event: string, handler: (...args: unknown[]) => void) => {
        const handlers = eventHandlers.get(event) ?? [];
        eventHandlers.set(
          event,
          handlers.filter((h) => h !== handler)
        );
      }),
    };

    (Room as unknown as jest.Mock).mockImplementation(() => mockRoom);
    (getRecordingPermissionsAsync as jest.Mock).mockResolvedValue({
      granted: true,
    });
    (requestRecordingPermissionsAsync as jest.Mock).mockResolvedValue({
      granted: true,
    });
    (getCameraPermissionsAsync as jest.Mock).mockResolvedValue({
      granted: true,
    });
    (requestCameraPermissionsAsync as jest.Mock).mockResolvedValue({
      granted: true,
    });
    (AudioSession.startAudioSession as jest.Mock).mockResolvedValue(undefined);
    (AudioSession.stopAudioSession as jest.Mock).mockResolvedValue(undefined);
  });

  it('crée une room unique et expose son état initial', async () => {
    const { result, rerender } = await renderHook(() =>
      useLiveKitRoom({
        callId: 'call-1',
        conversationId: 'conv-1',
        connect: false,
        onFatalDisconnect: jest.fn(),
      })
    );

    expect(result.current.room).toBeDefined();
    expect(result.current.connecting).toBe(false);
    expect(result.current.cameraEnabled).toBe(false);

    const firstRoom = result.current.room;
    await rerender({});
    expect(result.current.room).toBe(firstRoom);
  });

  it('se connecte quand connect() est appelé', async () => {
    const { result } = await renderHook(() =>
      useLiveKitRoom({
        callId: 'call-1',
        conversationId: 'conv-1',
        connect: false,
        onFatalDisconnect: jest.fn(),
      })
    );

    await act(async () => {
      await result.current.connect();
    });

    expect(getLiveKitConnection).toHaveBeenCalledWith('call-1', 'conv-1');
    expect(AudioSession.startAudioSession).toHaveBeenCalled();
    expect(mockRoom.connect).toHaveBeenCalledWith(
      'wss://example.com',
      'token'
    );
  });

  it('affiche une erreur si la permission micro est refusée', async () => {
    (getRecordingPermissionsAsync as jest.Mock).mockResolvedValue({
      granted: false,
    });
    (requestRecordingPermissionsAsync as jest.Mock).mockResolvedValue({
      granted: false,
    });

    const { result } = await renderHook(() =>
      useLiveKitRoom({
        callId: 'call-1',
        conversationId: 'conv-1',
        connect: false,
        onFatalDisconnect: jest.fn(),
      })
    );

    await act(async () => {
      await result.current.connect();
    });

    expect(result.current.error).toBe('Microphone permission denied.');
  });

  it('active la caméra pour un appel vidéo', async () => {
    const { result } = await renderHook(() =>
      useLiveKitRoom({
        callId: 'call-1',
        conversationId: 'conv-1',
        isVideoCall: true,
        connect: false,
        onFatalDisconnect: jest.fn(),
      })
    );

    await act(async () => {
      await result.current.connect();
    });

    expect(getCameraPermissionsAsync).toHaveBeenCalled();
    expect(mockRoom.localParticipant.setCameraEnabled).toHaveBeenCalledWith(
      true,
      { facingMode: 'user' }
    );
    expect(result.current.cameraEnabled).toBe(true);
  });

  it('ne demande pas la caméra pour un appel audio', async () => {
    const { result } = await renderHook(() =>
      useLiveKitRoom({
        callId: 'call-1',
        conversationId: 'conv-1',
        connect: false,
        onFatalDisconnect: jest.fn(),
      })
    );

    await act(async () => {
      await result.current.connect();
    });

    expect(getCameraPermissionsAsync).not.toHaveBeenCalled();
    expect(mockRoom.localParticipant.setCameraEnabled).not.toHaveBeenCalled();
  });

  it('accepte un appel vidéo avec la caméra éteinte', async () => {
    const { result } = await renderHook(() =>
      useLiveKitRoom({
        callId: 'call-1',
        conversationId: 'conv-1',
        isVideoCall: true,
        connect: false,
        onFatalDisconnect: jest.fn(),
      })
    );

    await act(async () => {
      await result.current.connect({ camera: false });
    });

    expect(getCameraPermissionsAsync).not.toHaveBeenCalled();
    expect(mockRoom.localParticipant.setCameraEnabled).not.toHaveBeenCalled();
    expect(result.current.cameraEnabled).toBe(false);
  });

  it('déconnecte la room et arrête la session audio', async () => {
    const { result } = await renderHook(() =>
      useLiveKitRoom({
        callId: 'call-1',
        conversationId: 'conv-1',
        connect: false,
        onFatalDisconnect: jest.fn(),
      })
    );

    await act(async () => {
      await result.current.connect();
    });

    mockRoom.state = 'connected';

    await act(async () => {
      await result.current.disconnect();
    });

    expect(mockRoom.disconnect).toHaveBeenCalled();
    expect(AudioSession.stopAudioSession).toHaveBeenCalled();
  });

  it('bascule le microphone', async () => {
    const { result } = await renderHook(() =>
      useLiveKitRoom({
        callId: 'call-1',
        conversationId: 'conv-1',
        connect: false,
        onFatalDisconnect: jest.fn(),
      })
    );

    await act(async () => {
      await result.current.connect();
    });

    await waitFor(() => {
      expect(result.current.connected).toBe(true);
    });

    await act(async () => {
      await result.current.toggleMute();
    });

    expect(
      mockRoom.localParticipant.setMicrophoneEnabled
    ).toHaveBeenLastCalledWith(false);
    expect(result.current.muted).toBe(true);
  });

  it('bascule le haut-parleur', async () => {
    Object.defineProperty(Platform, 'OS', {
      value: 'android',
      configurable: true,
    });

    const { result } = await renderHook(() =>
      useLiveKitRoom({
        callId: 'call-1',
        conversationId: 'conv-1',
        connect: false,
        onFatalDisconnect: jest.fn(),
      })
    );

    await act(async () => {
      await result.current.connect();
    });

    await waitFor(() => {
      expect(result.current.connected).toBe(true);
    });

    await act(async () => {
      await result.current.toggleSpeaker();
    });

    expect(AudioSession.getAudioOutputs).toHaveBeenCalled();
    expect(AudioSession.selectAudioOutput).toHaveBeenCalledWith('speaker');
    expect(result.current.speakerOn).toBe(true);
  });

  it('bascule la caméra', async () => {
    const { result } = await renderHook(() =>
      useLiveKitRoom({
        callId: 'call-1',
        conversationId: 'conv-1',
        isVideoCall: true,
        connect: false,
        onFatalDisconnect: jest.fn(),
      })
    );

    await act(async () => {
      await result.current.connect();
    });

    await waitFor(() => {
      expect(result.current.connected).toBe(true);
    });

    await act(async () => {
      await result.current.toggleCamera();
    });

    expect(mockRoom.localParticipant.setCameraEnabled).toHaveBeenLastCalledWith(
      false,
      { facingMode: 'user' }
    );
    expect(result.current.cameraEnabled).toBe(false);
  });

  it('ne se reconnecte pas si une connexion est déjà en cours', async () => {
    const { result } = await renderHook(() =>
      useLiveKitRoom({
        callId: 'call-1',
        conversationId: 'conv-1',
        connect: false,
        onFatalDisconnect: jest.fn(),
      })
    );

    mockRoom.connect = jest.fn(
      () => new Promise<void>((resolve) => setTimeout(resolve, 50))
    );

    await act(async () => {
      const first = result.current.connect();
      const second = result.current.connect();
      await Promise.all([first, second]);
    });

    expect(mockRoom.connect).toHaveBeenCalledTimes(1);
  });

  it('nettoie la room et les listeners au démontage', async () => {
    const { result, unmount } = await renderHook(() =>
      useLiveKitRoom({
        callId: 'call-1',
        conversationId: 'conv-1',
        connect: false,
        onFatalDisconnect: jest.fn(),
      })
    );

    await waitFor(() => {
      expect(mockRoom.on).toHaveBeenCalledWith(
        RoomEvent.ParticipantConnected,
        expect.any(Function)
      );
    });

    await act(async () => {
      await result.current.connect();
    });

    await unmount();

    expect(mockRoom.off).toHaveBeenCalledWith(
      RoomEvent.ParticipantConnected,
      expect.any(Function)
    );

    await waitFor(() => {
      expect(AudioSession.stopAudioSession).toHaveBeenCalled();
    });
  });

  it('passe en état de reconnexion et notifie la déconnexion', async () => {
    const onFatalDisconnect = jest.fn();

    const { result } = await renderHook(() =>
      useLiveKitRoom({
        callId: 'call-1',
        conversationId: 'conv-1',
        connect: false,
        onFatalDisconnect,
      })
    );

    await act(async () => {
      await result.current.connect();
    });

    const reconnectingHandlers =
      eventHandlers.get(RoomEvent.Reconnecting) ?? [];
    expect(reconnectingHandlers.length).toBeGreaterThan(0);

    await act(async () => {
      reconnectingHandlers.forEach((handler) => handler());
    });

    expect(result.current.reconnecting).toBe(true);

    const disconnectedHandlers =
      eventHandlers.get(RoomEvent.Disconnected) ?? [];

    await act(async () => {
      disconnectedHandlers.forEach((handler) => handler());
    });

    await waitFor(() => {
      expect(onFatalDisconnect).toHaveBeenCalledWith('Connection lost.');
    });
  });

  it('réinitialise l état et déconnecte l ancienne room quand le callId change', async () => {
    const { result, rerender } = await renderHook(
      ({ callId }: { callId: string }) =>
        useLiveKitRoom({
          callId,
          conversationId: 'conv-1',
          connect: true,
          onFatalDisconnect: jest.fn(),
        }),
      { initialProps: { callId: 'call-1' } }
    );

    await waitFor(() => {
      expect(result.current.connected).toBe(true);
    });

    // Simuler une room connectée pour que le cleanup force la déconnexion.
    mockRoom.state = 'connected';
    // Ralentir la reconnexion suivante pour pouvoir vérifier l'état réinitialisé.
    mockRoom.connect = jest.fn(
      () => new Promise<void>((resolve) => setTimeout(resolve, 200))
    );

    await act(async () => {
      rerender({ callId: 'call-2' });
    });

    // L'ancienne room doit être déconnectée.
    expect(mockRoom.disconnect).toHaveBeenCalled();
    // L'état connecté est réinitialisé pour le nouvel appel.
    expect(result.current.connected).toBe(false);
    expect(result.current.error).toBe('');
  });

  it('se connecte sur Web sans AudioSession ni startAudioSession', async () => {
    Object.defineProperty(Platform, 'OS', {
      value: 'web',
      configurable: true,
    });

    // Simuler l'absence de module natif AudioSession.
    jest.mock('@livekit/react-native', () => ({
      AudioSession: null,
    }));

    const { result } = await renderHook(() =>
      useLiveKitRoom({
        callId: 'call-web',
        conversationId: 'conv-web',
        connect: false,
        onFatalDisconnect: jest.fn(),
      })
    );

    await act(async () => {
      await result.current.connect();
    });

    expect(AudioSession.startAudioSession).not.toHaveBeenCalled();
    expect(mockRoom.connect).toHaveBeenCalledWith(
      'wss://example.com',
      'token'
    );
    expect(
      mockRoom.localParticipant.setMicrophoneEnabled
    ).toHaveBeenCalledWith(true);
    expect(result.current.error).toBe('');
    expect(result.current.connected).toBe(true);
  });

  it('change de caméra', async () => {
    const mockTrack = Object.assign(new (LocalVideoTrack as any)(), {
      restartTrack: jest.fn().mockResolvedValue(undefined),
    });

    mockRoom.localParticipant.getTrackPublication = jest.fn().mockReturnValue({
      track: mockTrack,
    });

    const { result } = await renderHook(() =>
      useLiveKitRoom({
        callId: 'call-1',
        conversationId: 'conv-1',
        isVideoCall: true,
        connect: false,
        onFatalDisconnect: jest.fn(),
      })
    );

    await act(async () => {
      await result.current.connect();
    });

    await waitFor(() => {
      expect(result.current.connected).toBe(true);
    });

    await act(async () => {
      await result.current.switchCamera();
    });

    expect(mockTrack.restartTrack).toHaveBeenCalledWith({
      facingMode: 'environment',
    });
    expect(result.current.facingMode).toBe('environment');
  });

  it('garde inRoom vrai et les toggles actifs quand tous les participants distants partent', async () => {
    mockRoom.remoteParticipants.set('remote-1', { identity: 'remote-1' });

    const { result } = await renderHook(() =>
      useLiveKitRoom({
        callId: 'call-1',
        conversationId: 'conv-1',
        connect: false,
        onFatalDisconnect: jest.fn(),
      })
    );

    await act(async () => {
      await result.current.connect();
    });

    const participantConnectedHandlers =
      eventHandlers.get(RoomEvent.ParticipantConnected) ?? [];
    const participantDisconnectedHandlers =
      eventHandlers.get(RoomEvent.ParticipantDisconnected) ?? [];

    await act(async () => {
      participantConnectedHandlers.forEach((handler) => handler());
    });

    await waitFor(() => {
      expect(result.current.connected).toBe(true);
      expect(result.current.inRoom).toBe(true);
    });

    mockRoom.remoteParticipants.clear();

    await act(async () => {
      participantDisconnectedHandlers.forEach((handler) => handler());
    });

    await waitFor(() => {
      expect(result.current.connected).toBe(false);
      expect(result.current.inRoom).toBe(true);
    });

    await act(async () => {
      await result.current.toggleMute();
    });

    expect(
      mockRoom.localParticipant.setMicrophoneEnabled
    ).toHaveBeenLastCalledWith(false);
    expect(result.current.muted).toBe(true);

    await act(async () => {
      await result.current.toggleSpeaker();
    });

    expect(AudioSession.getAudioOutputs).toHaveBeenCalled();
    expect(AudioSession.selectAudioOutput).toHaveBeenCalledWith('speaker');
    expect(result.current.speakerOn).toBe(true);
  });

  it('passe inRoom à faux après une déconnexion', async () => {
    const { result } = await renderHook(() =>
      useLiveKitRoom({
        callId: 'call-1',
        conversationId: 'conv-1',
        connect: false,
        onFatalDisconnect: jest.fn(),
      })
    );

    await act(async () => {
      await result.current.connect();
    });

    await waitFor(() => {
      expect(result.current.inRoom).toBe(true);
    });

    mockRoom.state = 'connected';

    await act(async () => {
      await result.current.disconnect();
    });

    await waitFor(() => {
      expect(result.current.inRoom).toBe(false);
    });
  });

  afterAll(() => {
    Object.defineProperty(Platform, 'OS', {
      value: originalPlatformOs,
      configurable: true,
    });
  });
});
