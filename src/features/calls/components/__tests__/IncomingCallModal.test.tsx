import IncomingCallModal from '@/features/calls/components/IncomingCallModal';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));

const mockGetCallWithParticipant = jest.fn();
const mockUpdateCallStatus = jest.fn();
const mockEndCall = jest.fn();
const mockDismissNotificationsByCallId = jest.fn();
const mockDismissFullScreenIncomingCall = jest.fn();
const mockLivekitConnect = jest.fn().mockResolvedValue(undefined);
const mockLivekitDisconnect = jest.fn().mockResolvedValue(undefined);
const mockToggleMute = jest.fn().mockResolvedValue(undefined);
const mockToggleSpeaker = jest.fn().mockResolvedValue(undefined);
const mockToggleCamera = jest.fn().mockResolvedValue(undefined);
const mockSwitchCamera = jest.fn().mockResolvedValue(undefined);

jest.mock('@/services/call.service', () => ({
  getCallWithParticipant: (callId: string) => mockGetCallWithParticipant(callId),
  updateCallStatus: (callId: string, status: string) =>
    mockUpdateCallStatus(callId, status),
  endCall: (callId: string, status: string, reason: string) =>
    mockEndCall(callId, status, reason),
}));

jest.mock('@/lib/notifications', () => ({
  dismissNotificationsByCallId: (callId: string) =>
    mockDismissNotificationsByCallId(callId),
}));

jest.mock('@/lib/full-screen-call', () => ({
  dismissFullScreenIncomingCall: () => mockDismissFullScreenIncomingCall(),
}));

jest.mock('expo-audio', () => ({
  useAudioPlayer: jest.fn(() => ({
    play: jest.fn(),
    pause: jest.fn(),
    loop: false,
  })),
}));

jest.mock('@/features/calls/hooks/useLiveKitRoom', () => ({
  useLiveKitRoom: jest.fn(() => ({
    room: {
      remoteParticipants: new Map(),
      localParticipant: { getTrackPublication: jest.fn() },
    },
    connect: mockLivekitConnect,
    disconnect: mockLivekitDisconnect,
    toggleMute: mockToggleMute,
    toggleSpeaker: mockToggleSpeaker,
    toggleCamera: mockToggleCamera,
    switchCamera: mockSwitchCamera,
    connected: false,
    connecting: false,
    reconnecting: false,
    muted: false,
    speakerOn: false,
    cameraEnabled: false,
    error: '',
  })),
}));

jest.mock('@/features/calls/hooks/useCallStatus', () => ({
  useCallStatus: jest.fn(() => ({
    callStatus: 'ringing',
    hasAccepted: false,
    error: '',
  })),
}));

jest.mock('@/lib/supabase', () => ({
  supabase: {
    channel: jest.fn(() => ({
      on: jest.fn().mockReturnThis(),
      subscribe: jest.fn().mockReturnThis(),
    })),
    removeChannel: jest.fn().mockResolvedValue(undefined),
    auth: {
      getSession: jest.fn().mockResolvedValue({
        data: { session: { user: { id: 'user-1' } } },
        error: null,
      }),
    },
  },
}));

describe('IncomingCallModal', () => {
  const baseCall = {
    id: 'call-1',
    conversation_id: 'conv-1',
    caller_id: 'caller-1',
    callee_id: 'user-1',
    status: 'ringing',
    mode: 'audio',
    type: 'private',
    created_at: new Date().toISOString(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetCallWithParticipant.mockResolvedValue({
      call: baseCall,
      participant: { fullName: 'Alice', avatarUrl: null },
    });
  });

  function mockVideoCall() {
    mockGetCallWithParticipant.mockResolvedValue({
      call: { ...baseCall, mode: 'video' },
      participant: { fullName: 'Alice', avatarUrl: null },
    });
  }

  it('ne rend rien sans appel', async () => {
    const { toJSON } = await render(
      <IncomingCallModal call={null} onClose={jest.fn()} />
    );
    expect(toJSON()).toBeNull();
  });

  it('affiche les informations de l appelant', async () => {
    const { getByText } = await render(
      <IncomingCallModal call={baseCall as any} onClose={jest.fn()} />
    );

    await waitFor(() => {
      expect(getByText('Alice')).toBeTruthy();
    });
    expect(getByText('Incoming voice call')).toBeTruthy();
  });

  it('accepte l appel et reste sur le meme ecran', async () => {
    const onClose = jest.fn();
    mockUpdateCallStatus.mockResolvedValue(undefined);

    const { getByTestId, queryByTestId } = await render(
      <IncomingCallModal call={baseCall as any} onClose={onClose} />
    );

    await waitFor(() => {
      expect(getByTestId('accept-button')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.press(getByTestId('accept-button'));
    });

    await waitFor(() => {
      expect(mockUpdateCallStatus).toHaveBeenCalledWith('call-1', 'accepted');
    });
    expect(mockDismissNotificationsByCallId).toHaveBeenCalledWith('call-1');
    expect(mockDismissFullScreenIncomingCall).toHaveBeenCalled();
    expect(mockLivekitConnect).toHaveBeenCalledWith({ camera: true });
    expect(mockPush).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(queryByTestId('end-button')).toBeTruthy();
  });

  it('affiche les informations d un appel video entrant', async () => {
    mockVideoCall();

    const { getByText, getByTestId } = await render(
      <IncomingCallModal call={baseCall as any} onClose={jest.fn()} />
    );

    await waitFor(() => {
      expect(getByText('Alice')).toBeTruthy();
    });
    expect(getByText('Incoming video call')).toBeTruthy();
    expect(getByTestId('accept-without-camera-button')).toBeTruthy();
  });

  it('accepte un appel video sans camera', async () => {
    const onClose = jest.fn();
    mockVideoCall();
    mockUpdateCallStatus.mockResolvedValue(undefined);

    const { getByTestId } = await render(
      <IncomingCallModal call={baseCall as any} onClose={onClose} />
    );

    await waitFor(() => {
      expect(getByTestId('accept-without-camera-button')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.press(getByTestId('accept-without-camera-button'));
    });

    await waitFor(() => {
      expect(mockUpdateCallStatus).toHaveBeenCalledWith('call-1', 'accepted');
    });
    expect(mockLivekitConnect).toHaveBeenCalledWith({ camera: false });
  });

  it('refuse l appel', async () => {
    const onClose = jest.fn();
    mockEndCall.mockResolvedValue(undefined);

    const { getByTestId } = await render(
      <IncomingCallModal call={baseCall as any} onClose={onClose} />
    );

    await waitFor(() => {
      expect(getByTestId('decline-button')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.press(getByTestId('decline-button'));
    });

    await waitFor(() => {
      expect(mockEndCall).toHaveBeenCalledWith('call-1', 'declined', 'declined');
    });
    expect(mockDismissNotificationsByCallId).toHaveBeenCalledWith('call-1');
    expect(mockDismissFullScreenIncomingCall).toHaveBeenCalled();
    expect(mockLivekitDisconnect).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });
});
