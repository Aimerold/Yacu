import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

const mockBack = jest.fn();
const mockReplace = jest.fn();
const mockCanGoBack = jest.fn().mockReturnValue(true);

let mockCallId = 'call-1';
let mockConversationId = 'conv-1';

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({
    callId: mockCallId,
    conversationId: mockConversationId,
  }),
  useRouter: () => ({
    back: mockBack,
    replace: mockReplace,
    canGoBack: mockCanGoBack,
  }),
}));

const mockConnect = jest.fn().mockResolvedValue(undefined);
const mockDisconnect = jest.fn().mockResolvedValue(undefined);
const mockToggleMute = jest.fn();
const mockToggleSpeaker = jest.fn();
const mockToggleCamera = jest.fn();
const mockSwitchCamera = jest.fn();

let mockLiveKitReturn = {
  room: {},
  connect: mockConnect,
  disconnect: mockDisconnect,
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
};

jest.mock('@/features/calls/hooks/useLiveKitRoom', () => ({
  useLiveKitRoom: jest.fn(() => mockLiveKitReturn),
}));

let mockCallStatusReturn = {
  callStatus: 'ringing',
  hasAccepted: false,
  error: '',
};

jest.mock('@/features/calls/hooks/useCallStatus', () => ({
  useCallStatus: jest.fn(() => mockCallStatusReturn),
}));

jest.mock('@/features/calls/hooks/useCallRingtone', () => ({
  useCallRingtone: jest.fn(() => ({ stop: jest.fn() })),
}));

const mockGetCallWithParticipant = jest.fn();
const mockUpdateCallStatus = jest.fn().mockResolvedValue(undefined);
const mockEndCall = jest.fn().mockResolvedValue(undefined);

jest.mock('@/services/call.service', () => ({
  getCallWithParticipant: (...args: unknown[]) => mockGetCallWithParticipant(...args),
  updateCallStatus: (...args: unknown[]) => mockUpdateCallStatus(...args),
  endCall: (...args: unknown[]) => mockEndCall(...args),
}));

jest.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: jest.fn().mockResolvedValue({
        data: { session: { user: { id: 'user-caller' } } },
        error: null,
      }),
    },
  },
}));

jest.mock('@/lib/active-call', () => ({
  setActiveCallId: jest.fn(),
}));

jest.mock('@/lib/full-screen-call', () => ({
  dismissFullScreenIncomingCall: jest.fn(),
}));

jest.mock('@/lib/notifications', () => ({
  dismissNotificationsByCallId: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('@/components/ui/Avatar', () => {
  const { Text } = require('react-native');
  return function MockAvatar({ name }: { name: string }) {
    return <Text testID="avatar">{`Avatar:${name}`}</Text>;
  };
});

import CallScreen from '@/app/(app)/call/[callId]';

describe('CallScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCallStatusReturn = { callStatus: 'ringing', hasAccepted: false, error: '' };
    mockLiveKitReturn = {
      room: {},
      connect: mockConnect,
      disconnect: mockDisconnect,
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
    };
  });

  function mockCaller(mode = 'audio') {
    mockGetCallWithParticipant.mockResolvedValue({
      call: {
        id: mockCallId,
        conversation_id: mockConversationId,
        caller_id: 'user-caller',
        callee_id: 'user-callee',
        status: 'ringing',
        mode,
        type: 'private',
      },
      participant: { fullName: 'Alice', avatarUrl: null },
    });
  }

  function mockCallee(mode = 'audio') {
    mockGetCallWithParticipant.mockResolvedValue({
      call: {
        id: mockCallId,
        conversation_id: mockConversationId,
        caller_id: 'user-caller',
        callee_id: 'user-callee',
        status: 'ringing',
        mode,
        type: 'private',
      },
      participant: { fullName: 'Bob', avatarUrl: null },
    });
  }

  it('affiche l interface d attente pour l appelant', async () => {
    mockCaller();

    const { getByText, getByTestId } = await render(
      <CallScreen />
    );

    await waitFor(() => {
      expect(getByText('Alice')).toBeTruthy();
    });

    expect(getByText('Appel en attente de réponse…')).toBeTruthy();
    expect(getByTestId('cancel-button')).toBeTruthy();
  });

  it('affiche l interface d attente video pour l appelant', async () => {
    mockCaller('video');

    const { getByText, getByTestId } = await render(
      <CallScreen />
    );

    await waitFor(() => {
      expect(getByText('Alice')).toBeTruthy();
    });

    expect(getByText('Appel vidéo en attente de réponse…')).toBeTruthy();
    expect(getByTestId('cancel-button')).toBeTruthy();
  });

  it('affiche l interface entrante pour le destinataire', async () => {
    jest.mocked(require('@/lib/supabase').supabase.auth.getSession).mockResolvedValue({
      data: { session: { user: { id: 'user-callee' } } },
      error: null,
    });
    mockCallee();

    const { getByText, getByTestId } = await render(
      <CallScreen />
    );

    await waitFor(() => {
      expect(getByText('Bob')).toBeTruthy();
    });

    expect(getByText('Appel audio entrant')).toBeTruthy();
    expect(getByTestId('accept-button')).toBeTruthy();
    expect(getByTestId('decline-button')).toBeTruthy();
  });

  it('affiche l interface entrante video pour le destinataire', async () => {
    jest.mocked(require('@/lib/supabase').supabase.auth.getSession).mockResolvedValue({
      data: { session: { user: { id: 'user-callee' } } },
      error: null,
    });
    mockCallee('video');

    const { getByText, getByTestId } = await render(
      <CallScreen />
    );

    await waitFor(() => {
      expect(getByText('Bob')).toBeTruthy();
    });

    expect(getByText('Appel vidéo entrant')).toBeTruthy();
    expect(getByTestId('accept-button')).toBeTruthy();
    expect(getByTestId('decline-button')).toBeTruthy();
    expect(getByTestId('accept-without-camera-button')).toBeTruthy();
  });

  it('passe a l interface connectée quand l appel est accepté', async () => {
    jest.mocked(require('@/lib/supabase').supabase.auth.getSession).mockResolvedValue({
      data: { session: { user: { id: 'user-callee' } } },
      error: null,
    });
    mockCallee();

    const { getByTestId } = await render(
      <CallScreen />
    );

    await waitFor(() => {
      expect(getByTestId('accept-button')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.press(getByTestId('accept-button'));
    });

    expect(mockUpdateCallStatus).toHaveBeenCalledWith(mockCallId, 'accepted');
    expect(mockConnect).toHaveBeenCalledWith({ camera: true });
  });

  it('raccroche et termine l appel', async () => {
    mockCaller();
    mockCallStatusReturn = { callStatus: 'accepted', hasAccepted: true, error: '' };

    const { getByTestId } = await render(
      <CallScreen />
    );

    await waitFor(() => {
      expect(getByTestId('end-button')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.press(getByTestId('end-button'));
    });

    await waitFor(() => {
      expect(mockEndCall).toHaveBeenCalledWith(mockCallId, 'ended', 'hangup');
    });
    expect(mockDisconnect).toHaveBeenCalled();
  });
});
