import { render, waitFor } from '@testing-library/react-native';

const mockBack = jest.fn();
const mockReplace = jest.fn();
const mockCanGoBack = jest.fn().mockReturnValue(true);

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({
    callId: 'call-1',
    conversationId: 'conv-1',
  }),
  useRouter: () => ({
    back: mockBack,
    replace: mockReplace,
    canGoBack: mockCanGoBack,
  }),
}));

const mockGetCallType = jest.fn().mockRejectedValue(new Error('network'));
const mockGetCallWithParticipant = jest.fn();

jest.mock('@/services/call.service', () => ({
  getCallType: (callId: string) => mockGetCallType(callId),
  getCallWithParticipant: (...args: unknown[]) => mockGetCallWithParticipant(...args),
  updateCallStatus: jest.fn().mockResolvedValue(undefined),
  endCall: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('@/features/calls/config', () => ({
  GROUP_CALLS_ENABLED: true,
  CALL_RINGING_TIMEOUT_SECONDS: 45,
}));

jest.mock('@/features/calls/components/GroupCallScreen', () => ({
  __esModule: true,
  default: function MockGroupCallScreen() {
    return null;
  },
}));

jest.mock('@/features/calls/hooks/useLiveKitRoom', () => ({
  useLiveKitRoom: jest.fn(() => ({
    room: {},
    connect: jest.fn().mockResolvedValue(undefined),
    disconnect: jest.fn().mockResolvedValue(undefined),
    toggleMute: jest.fn(),
    toggleSpeaker: jest.fn(),
    toggleCamera: jest.fn(),
    switchCamera: jest.fn(),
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

jest.mock('@/features/calls/hooks/useCallRingtone', () => ({
  useCallRingtone: jest.fn(() => ({ stop: jest.fn() })),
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

describe('CallScreen — erreur de lecture du type', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetCallWithParticipant.mockResolvedValue({
      call: {
        id: 'call-1',
        conversation_id: 'conv-1',
        caller_id: 'user-caller',
        callee_id: 'user-callee',
        status: 'ringing',
        mode: 'audio',
        type: 'private',
      },
      participant: { fullName: 'Alice', avatarUrl: null },
    });
  });

  it('affiche l écran privé en cas d erreur de getCallType', async () => {
    const { getByText } = await render(<CallScreen />);

    await waitFor(() => {
      expect(getByText('Alice')).toBeTruthy();
    });
  });
});
