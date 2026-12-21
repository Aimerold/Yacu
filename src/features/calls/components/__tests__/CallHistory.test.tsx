import CallHistory from '@/features/calls/components/CallHistory';
import { getLatestCall, startAudioCall, startVideoCall } from '@/services/call.service';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));

const mockGetLatestCall = getLatestCall as jest.MockedFunction<typeof getLatestCall>;
const mockStartAudioCall = startAudioCall as jest.MockedFunction<typeof startAudioCall>;
const mockStartVideoCall = startVideoCall as jest.MockedFunction<typeof startVideoCall>;

jest.mock('@/services/call.service', () => ({
  getLatestCall: jest.fn(),
  startAudioCall: jest.fn(),
  startVideoCall: jest.fn(),
}));

jest.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: jest.fn().mockResolvedValue({
        data: { session: { user: { id: 'user-1' } } },
        error: null,
      }),
    },
    channel: jest.fn(() => ({
      on: jest.fn().mockReturnThis(),
      subscribe: jest.fn().mockReturnThis(),
    })),
    removeChannel: jest.fn().mockResolvedValue(undefined),
  },
}));

describe('CallHistory', () => {
  const basePrivateCall = {
    id: 'call-1',
    conversation_id: 'conv-1',
    caller_id: 'user-2',
    callee_id: 'user-1',
    status: 'missed',
    end_reason: null,
    type: 'private',
    mode: 'audio',
    created_at: new Date().toISOString(),
    started_at: null,
    ended_at: null,
  } as const;

  beforeEach(() => {
    jest.clearAllMocks();
    mockStartAudioCall.mockResolvedValue({
      id: 'call-2',
      conversation_id: 'conv-1',
      caller_id: 'user-1',
      callee_id: 'user-2',
      status: 'ringing',
      end_reason: null,
      type: 'private',
      mode: 'audio',
      created_at: new Date().toISOString(),
      started_at: null,
      ended_at: null,
    });
  });

  it('relance un appel privé reçu vers l’appelant', async () => {
    mockGetLatestCall.mockResolvedValue(basePrivateCall);

    const { getByText } = await act(async () =>
      render(<CallHistory conversationId="conv-1" />)
    );

    await waitFor(() => {
      expect(getByText('Appel manqué')).toBeTruthy();
    });

    fireEvent.press(getByText('Appel manqué'));

    await waitFor(() => {
      expect(mockStartAudioCall).toHaveBeenCalledWith('conv-1', 'user-2');
    });
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/call/[callId]',
      params: { callId: 'call-2', conversationId: 'conv-1' },
    });
  });

  it('relance un appel privé passé vers le correspondant', async () => {
    mockGetLatestCall.mockResolvedValue({
      ...basePrivateCall,
      caller_id: 'user-1',
      callee_id: 'user-2',
      status: 'ended',
      end_reason: 'hangup',
    });

    const { getByText } = await act(async () =>
      render(<CallHistory conversationId="conv-1" />)
    );

    await waitFor(() => {
      expect(getByText('Appel sortant')).toBeTruthy();
    });

    fireEvent.press(getByText('Appel sortant'));

    await waitFor(() => {
      expect(mockStartAudioCall).toHaveBeenCalledWith('conv-1', 'user-2');
    });
  });

  it('ne relance pas un appel de groupe', async () => {
    mockGetLatestCall.mockResolvedValue({
      ...basePrivateCall,
      caller_id: 'user-2',
      callee_id: null,
      status: 'ended',
      end_reason: 'hangup',
      type: 'group',
    });

    const { getByText } = await act(async () =>
      render(<CallHistory conversationId="conv-1" />)
    );

    await waitFor(() => {
      expect(getByText('Appel sortant')).toBeTruthy();
    });

    fireEvent.press(getByText('Appel sortant'));

    await waitFor(() => {
      expect(mockStartAudioCall).not.toHaveBeenCalled();
      expect(mockStartVideoCall).not.toHaveBeenCalled();
      expect(mockPush).not.toHaveBeenCalled();
    });
  });
});
