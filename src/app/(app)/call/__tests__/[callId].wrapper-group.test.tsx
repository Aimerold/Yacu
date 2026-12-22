import { render, waitFor } from '@testing-library/react-native';

const mockBack = jest.fn();
const mockReplace = jest.fn();
const mockCanGoBack = jest.fn().mockReturnValue(true);

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({
    callId: 'call-group-1',
    conversationId: 'conv-group-1',
  }),
  useRouter: () => ({
    back: mockBack,
    replace: mockReplace,
    canGoBack: mockCanGoBack,
  }),
}));

const mockGetCallType = jest.fn().mockResolvedValue('group');

jest.mock('@/services/call.service', () => ({
  getCallType: (callId: string) => mockGetCallType(callId),
  getCallWithParticipant: jest.fn(),
  updateCallStatus: jest.fn().mockResolvedValue(undefined),
  endCall: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('@/features/calls/config', () => ({
  GROUP_CALLS_ENABLED: true,
  CALL_RINGING_TIMEOUT_SECONDS: 45,
}));

jest.mock('@/features/calls/components/GroupCallScreen', () => ({
  __esModule: true,
  default: function MockGroupCallScreen(props: {
    callId: string;
    conversationId: string;
  }) {
    const { Text } = require('react-native');
    return (
      <Text testID="group-call-screen">{`${props.callId}:${props.conversationId}`}</Text>
    );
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

jest.mock('@/lib/active-call', () => ({
  setActiveCallId: jest.fn(),
}));

jest.mock('@/lib/full-screen-call', () => ({
  dismissFullScreenIncomingCall: jest.fn(),
}));

jest.mock('@/lib/notifications', () => ({
  dismissNotificationsByCallId: jest.fn().mockResolvedValue(undefined),
}));

import CallScreen from '@/app/(app)/call/[callId]';

describe('CallScreen — aiguillage groupe', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('affiche GroupCallScreen pour un appel de groupe', async () => {
    const { getByTestId } = await render(<CallScreen />);

    await waitFor(() => {
      expect(getByTestId('group-call-screen')).toBeTruthy();
    });

    expect(getByTestId('group-call-screen').children[0]).toBe(
      'call-group-1:conv-group-1'
    );
  });
});
