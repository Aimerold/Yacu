import { act, renderHook, waitFor } from '@testing-library/react-native';

const mockChannel = {
  on: jest.fn().mockReturnThis(),
  subscribe: jest.fn().mockReturnThis(),
};

const mockRemoveChannel = jest.fn().mockResolvedValue(undefined);
const mockChannelBuilder = jest.fn((..._args: unknown[]) => mockChannel);

let mockSelectChain: {
  select: jest.Mock;
  eq: jest.Mock;
  in: jest.Mock;
  maybeSingle: jest.Mock;
};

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
    from: jest.fn(() => mockSelectChain),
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
  GROUP_CALLS_ENABLED: true,
  CALL_RINGING_TIMEOUT_SECONDS: 45,
}));

import { useIncomingCalls } from '@/features/calls/hooks/useIncomingCalls';

type ParticipantPayload = {
  call_id: string;
  user_id: string;
  status: string;
};

const groupCall = {
  id: 'call-group-1',
  conversation_id: 'conv-group-1',
  caller_id: 'caller-1',
  callee_id: null,
  status: 'ringing',
  end_reason: null,
  type: 'group' as const,
  mode: 'audio' as const,
  created_at: new Date().toISOString(),
  started_at: null,
  ended_at: null,
};

describe('useIncomingCalls — invitations de groupe', () => {
  let groupInsertHandler: ((payload: { new: ParticipantPayload }) => void) | null = null;
  let groupUpdateHandler: ((payload: { new: ParticipantPayload }) => void) | null = null;

  beforeEach(() => {
    jest.clearAllMocks();
    mockActiveCallId = null;
    groupInsertHandler = null;
    groupUpdateHandler = null;

    mockSelectChain = {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      in: jest.fn().mockReturnThis(),
      maybeSingle: jest.fn().mockResolvedValue({ data: null, error: null }),
    };

    mockChannel.on.mockImplementation(
      (
        _event: string,
        _filter: unknown,
        handler: (payload: { new: unknown }) => void
      ) => {
        if (_event === 'postgres_changes') {
          const typedFilter = _filter as { event?: string; table?: string };
          if (typedFilter.table === 'call_participants') {
            if (typedFilter.event === 'INSERT') {
              groupInsertHandler = handler as (
                payload: { new: ParticipantPayload }
              ) => void;
            } else if (typedFilter.event === 'UPDATE') {
              groupUpdateHandler = handler as (
                payload: { new: ParticipantPayload }
              ) => void;
            }
          }
        }
        return mockChannel;
      }
    );
  });

  it('affiche IncomingCallModal pour une invitation de groupe', async () => {
    mockSelectChain.maybeSingle.mockResolvedValue({
      data: groupCall,
      error: null,
    });

    const { result } = await renderHook(() => useIncomingCalls());

    await waitFor(() => {
      expect(mockChannelBuilder).toHaveBeenCalledWith(
        'incoming-group-invitations:user-1'
      );
    });

    await act(async () => {
      groupInsertHandler?.({
        new: {
          call_id: 'call-group-1',
          user_id: 'user-1',
          status: 'invited',
        },
      });
    });

    await waitFor(() => {
      expect(result.current.incomingCall).not.toBeNull();
    });
    expect(result.current.incomingCall?.id).toBe('call-group-1');
  });

  it('ne affiche pas le modal si CallScreen est déjà ouvert pour le même appel', async () => {
    mockActiveCallId = 'call-group-1';
    mockSelectChain.maybeSingle.mockResolvedValue({
      data: groupCall,
      error: null,
    });

    const { result } = await renderHook(() => useIncomingCalls());

    await waitFor(() => {
      expect(mockChannelBuilder).toHaveBeenCalled();
    });

    await act(async () => {
      groupInsertHandler?.({
        new: {
          call_id: 'call-group-1',
          user_id: 'user-1',
          status: 'invited',
        },
      });
    });

    expect(result.current.incomingCall).toBeNull();
  });

  it('affiche le modal pour un appel de groupe déjà accepted', async () => {
    mockSelectChain.maybeSingle.mockResolvedValue({
      data: { ...groupCall, status: 'accepted' },
      error: null,
    });

    const { result } = await renderHook(() => useIncomingCalls());

    await waitFor(() => {
      expect(mockChannelBuilder).toHaveBeenCalled();
    });

    await act(async () => {
      groupInsertHandler?.({
        new: {
          call_id: 'call-group-1',
          user_id: 'user-1',
          status: 'invited',
        },
      });
    });

    await waitFor(() => {
      expect(result.current.incomingCall?.id).toBe('call-group-1');
    });
  });

  it('affiche le modal pour un appel de groupe déjà ongoing', async () => {
    mockSelectChain.maybeSingle.mockResolvedValue({
      data: { ...groupCall, status: 'ongoing' },
      error: null,
    });

    const { result } = await renderHook(() => useIncomingCalls());

    await waitFor(() => {
      expect(mockChannelBuilder).toHaveBeenCalled();
    });

    await act(async () => {
      groupInsertHandler?.({
        new: {
          call_id: 'call-group-1',
          user_id: 'user-1',
          status: 'invited',
        },
      });
    });

    await waitFor(() => {
      expect(result.current.incomingCall?.id).toBe('call-group-1');
    });
  });

  it('ignore les invitations non invited', async () => {
    mockSelectChain.maybeSingle.mockResolvedValue({
      data: groupCall,
      error: null,
    });

    const { result } = await renderHook(() => useIncomingCalls());

    await waitFor(() => {
      expect(mockChannelBuilder).toHaveBeenCalled();
    });

    await act(async () => {
      groupInsertHandler?.({
        new: {
          call_id: 'call-group-1',
          user_id: 'user-1',
          status: 'accepted',
        },
      });
    });

    expect(result.current.incomingCall).toBeNull();
  });

  it('ignore les appels de groupe terminés', async () => {
    mockSelectChain.maybeSingle.mockResolvedValue({
      data: null,
      error: null,
    });

    const { result } = await renderHook(() => useIncomingCalls());

    await waitFor(() => {
      expect(mockChannelBuilder).toHaveBeenCalled();
    });

    await act(async () => {
      groupInsertHandler?.({
        new: {
          call_id: 'call-group-1',
          user_id: 'user-1',
          status: 'invited',
        },
      });
    });

    expect(result.current.incomingCall).toBeNull();
  });

  it('ferme le modal quand l invitation est marquée missed', async () => {
    mockSelectChain.maybeSingle.mockResolvedValue({
      data: groupCall,
      error: null,
    });

    const { result } = await renderHook(() => useIncomingCalls());

    await waitFor(() => {
      expect(mockChannelBuilder).toHaveBeenCalled();
    });

    await act(async () => {
      groupInsertHandler?.({
        new: {
          call_id: 'call-group-1',
          user_id: 'user-1',
          status: 'invited',
        },
      });
    });

    await waitFor(() => {
      expect(result.current.incomingCall?.id).toBe('call-group-1');
    });

    await act(async () => {
      groupUpdateHandler?.({
        new: {
          call_id: 'call-group-1',
          user_id: 'user-1',
          status: 'missed',
        },
      });
    });

    await waitFor(() => {
      expect(result.current.incomingCall).toBeNull();
    });
    await waitFor(() => {
      expect(mockDismissNotificationsByCallId).toHaveBeenCalledWith(
        'call-group-1'
      );
    });
  });

  it('ferme le modal quand l invitation est refusée', async () => {
    mockSelectChain.maybeSingle.mockResolvedValue({
      data: groupCall,
      error: null,
    });

    const { result } = await renderHook(() => useIncomingCalls());

    await waitFor(() => {
      expect(mockChannelBuilder).toHaveBeenCalled();
    });

    await act(async () => {
      groupInsertHandler?.({
        new: {
          call_id: 'call-group-1',
          user_id: 'user-1',
          status: 'invited',
        },
      });
    });

    await waitFor(() => {
      expect(result.current.incomingCall?.id).toBe('call-group-1');
    });

    await act(async () => {
      groupUpdateHandler?.({
        new: {
          call_id: 'call-group-1',
          user_id: 'user-1',
          status: 'declined',
        },
      });
    });

    await waitFor(() => {
      expect(result.current.incomingCall).toBeNull();
    });
  });

  it('ferme le modal quand l invite quitte l appel', async () => {
    mockSelectChain.maybeSingle.mockResolvedValue({
      data: groupCall,
      error: null,
    });

    const { result } = await renderHook(() => useIncomingCalls());

    await waitFor(() => {
      expect(mockChannelBuilder).toHaveBeenCalled();
    });

    await act(async () => {
      groupInsertHandler?.({
        new: {
          call_id: 'call-group-1',
          user_id: 'user-1',
          status: 'invited',
        },
      });
    });

    await waitFor(() => {
      expect(result.current.incomingCall?.id).toBe('call-group-1');
    });

    await act(async () => {
      groupUpdateHandler?.({
        new: {
          call_id: 'call-group-1',
          user_id: 'user-1',
          status: 'left',
        },
      });
    });

    await waitFor(() => {
      expect(result.current.incomingCall).toBeNull();
    });
  });

  it('ne ferme pas le modal pour une mise à jour non terminale', async () => {
    mockSelectChain.maybeSingle.mockResolvedValue({
      data: groupCall,
      error: null,
    });

    const { result } = await renderHook(() => useIncomingCalls());

    await waitFor(() => {
      expect(mockChannelBuilder).toHaveBeenCalled();
    });

    await act(async () => {
      groupInsertHandler?.({
        new: {
          call_id: 'call-group-1',
          user_id: 'user-1',
          status: 'invited',
        },
      });
    });

    await waitFor(() => {
      expect(result.current.incomingCall?.id).toBe('call-group-1');
    });

    await act(async () => {
      groupUpdateHandler?.({
        new: {
          call_id: 'call-group-1',
          user_id: 'user-1',
          status: 'accepted',
        },
      });
    });

    await waitFor(() => {
      expect(result.current.incomingCall?.id).toBe('call-group-1');
    });
  });

  it('ne plante pas si la lecture de l appel échoue', async () => {
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    mockSelectChain.maybeSingle.mockRejectedValue(new Error('network'));

    const { result } = await renderHook(() => useIncomingCalls());

    await waitFor(() => {
      expect(mockChannelBuilder).toHaveBeenCalled();
    });

    await expect(
      act(async () => {
        groupInsertHandler?.({
          new: {
            call_id: 'call-group-1',
            user_id: 'user-1',
            status: 'invited',
          },
        });
      })
    ).resolves.toBeUndefined();

    expect(result.current.incomingCall).toBeNull();
    consoleError.mockRestore();
  });

  it('supprime les canaux au démontage', async () => {
    const { unmount } = await renderHook(() => useIncomingCalls());

    await waitFor(() => {
      expect(mockChannelBuilder).toHaveBeenCalledTimes(2);
    });

    unmount();

    await waitFor(() => {
      expect(mockRemoveChannel).toHaveBeenCalledTimes(2);
    });
  });
});
