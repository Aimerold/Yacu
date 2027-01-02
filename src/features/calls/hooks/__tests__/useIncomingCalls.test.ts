import { act, renderHook, waitFor } from '@testing-library/react-native';

const mockChannel = {
  on: jest.fn().mockReturnThis(),
  subscribe: jest.fn().mockReturnThis(),
};

const mockRemoveChannel = jest.fn().mockResolvedValue(undefined);
const mockChannelBuilder = jest.fn((..._args: unknown[]) => mockChannel);

jest.mock('@/lib/supabase', () => ({
  supabase: {
    channel: (...args: unknown[]) => mockChannelBuilder(...args),
    removeChannel: (channel: unknown) => mockRemoveChannel(channel),
    auth: {
      getSession: jest.fn().mockResolvedValue({
        data: { session: { user: { id: 'user-1' } } },
        error: null,
      }),
    },
  },
}));

const mockDismissNotificationsByCallId = jest.fn().mockResolvedValue(undefined);

jest.mock('@/lib/notifications', () => ({
  dismissNotificationsByCallId: (callId: string) =>
    mockDismissNotificationsByCallId(callId),
}));

let mockActiveCallId: string | null = null;

jest.mock('@/lib/active-call', () => ({
  getActiveCallId: () => mockActiveCallId,
}));

jest.mock('@/features/calls/config', () => ({
  CALL_RINGING_TIMEOUT_SECONDS: 45,
  GROUP_CALLS_ENABLED: false,
}));

import { useIncomingCalls } from '@/features/calls/hooks/useIncomingCalls';

type CallPayload = {
  id: string;
  conversation_id: string;
  caller_id: string;
  callee_id: string;
  status: string;
};

describe('useIncomingCalls', () => {
  let insertHandler: ((payload: { new: CallPayload }) => void) | null = null;
  let updateHandler: ((payload: { new: CallPayload }) => void) | null = null;

  beforeEach(() => {
    jest.clearAllMocks();
    mockActiveCallId = null;
    insertHandler = null;
    updateHandler = null;

    mockChannel.on.mockImplementation(
      (
        _event: string,
        _filter: unknown,
        handler: (payload: { new: CallPayload }) => void
      ) => {
        if (_event === 'postgres_changes') {
          const typedFilter = _filter as { event?: string };
          if (typedFilter.event === 'INSERT') {
            insertHandler = handler;
          } else if (typedFilter.event === 'UPDATE') {
            updateHandler = handler;
          }
        }
        return mockChannel;
      }
    );
  });

  it('affiche IncomingCallModal pour un appel entrant', async () => {
    const { result } = await renderHook(() => useIncomingCalls());

    await waitFor(() => {
      expect(mockChannelBuilder).toHaveBeenCalledWith('incoming-calls:user-1');
    });

    await act(async () => {
      insertHandler?.({
        new: {
          id: 'call-1',
          conversation_id: 'conv-1',
          caller_id: 'caller-1',
          callee_id: 'user-1',
          status: 'ringing',
        },
      });
    });

    await waitFor(() => {
      expect(result.current.incomingCall).not.toBeNull();
    });
    expect(result.current.incomingCall?.id).toBe('call-1');
  });

  it('ne affiche pas IncomingCallModal si CallScreen est déjà ouvert pour le même appel', async () => {
    mockActiveCallId = 'call-1';

    const { result } = await renderHook(() => useIncomingCalls());

    await waitFor(() => {
      expect(mockChannelBuilder).toHaveBeenCalled();
    });

    await act(async () => {
      insertHandler?.({
        new: {
          id: 'call-1',
          conversation_id: 'conv-1',
          caller_id: 'caller-1',
          callee_id: 'user-1',
          status: 'ringing',
        },
      });
    });

    expect(result.current.incomingCall).toBeNull();
  });

  it('affiche IncomingCallModal pour un autre appel même si CallScreen est ouvert', async () => {
    mockActiveCallId = 'call-1';

    const { result } = await renderHook(() => useIncomingCalls());

    await waitFor(() => {
      expect(mockChannelBuilder).toHaveBeenCalled();
    });

    await act(async () => {
      insertHandler?.({
        new: {
          id: 'call-2',
          conversation_id: 'conv-2',
          caller_id: 'caller-2',
          callee_id: 'user-1',
          status: 'ringing',
        },
      });
    });

    await waitFor(() => {
      expect(result.current.incomingCall?.id).toBe('call-2');
    });
  });

  it('garde IncomingCallModal ouvert quand l appel est accepte', async () => {
    const { result } = await renderHook(() => useIncomingCalls());

    await waitFor(() => {
      expect(mockChannelBuilder).toHaveBeenCalled();
    });

    await act(async () => {
      insertHandler?.({
        new: {
          id: 'call-1',
          conversation_id: 'conv-1',
          caller_id: 'caller-1',
          callee_id: 'user-1',
          status: 'ringing',
        },
      });
    });

    await waitFor(() => {
      expect(result.current.incomingCall?.id).toBe('call-1');
    });

    await act(async () => {
      updateHandler?.({
        new: {
          id: 'call-1',
          conversation_id: 'conv-1',
          caller_id: 'caller-1',
          callee_id: 'user-1',
          status: 'accepted',
        },
      });
    });

    await waitFor(() => {
      expect(result.current.incomingCall).not.toBeNull();
    });
    await waitFor(() => {
      expect(mockDismissNotificationsByCallId).toHaveBeenCalledWith('call-1');
    });
  });

  it('ferme IncomingCallModal quand l appel est termine', async () => {
    const { result } = await renderHook(() => useIncomingCalls());

    await waitFor(() => {
      expect(mockChannelBuilder).toHaveBeenCalled();
    });

    await act(async () => {
      insertHandler?.({
        new: {
          id: 'call-1',
          conversation_id: 'conv-1',
          caller_id: 'caller-1',
          callee_id: 'user-1',
          status: 'ringing',
        },
      });
    });

    await waitFor(() => {
      expect(result.current.incomingCall?.id).toBe('call-1');
    });

    await act(async () => {
      updateHandler?.({
        new: {
          id: 'call-1',
          conversation_id: 'conv-1',
          caller_id: 'caller-1',
          callee_id: 'user-1',
          status: 'ended',
        },
      });
    });

    await waitFor(() => {
      expect(result.current.incomingCall).toBeNull();
    });
  });

  it('supprime le canal au démontage', async () => {
    const { unmount } = await renderHook(() => useIncomingCalls());

    await waitFor(() => {
      expect(mockChannelBuilder).toHaveBeenCalled();
    });

    unmount();

    await waitFor(() => {
      expect(mockRemoveChannel).toHaveBeenCalledWith(mockChannel);
    });
  });
});
