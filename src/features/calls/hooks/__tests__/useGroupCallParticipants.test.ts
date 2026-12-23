import { act, renderHook, waitFor } from '@testing-library/react-native';

const mockSelectChain = {
  select: jest.fn().mockReturnThis(),
  eq: jest.fn().mockReturnThis(),
};

const mockChannel = {
  on: jest.fn().mockReturnThis(),
  subscribe: jest.fn().mockReturnThis(),
};

const mockRemoveChannel = jest.fn().mockResolvedValue(undefined);
const mockChannelBuilder = jest.fn((..._args: unknown[]) => mockChannel);

let mockSelectData: unknown[] = [];

jest.mock('@/lib/supabase', () => ({
  supabase: {
    channel: (...args: unknown[]) => mockChannelBuilder(...args),
    removeChannel: (channel: unknown) => mockRemoveChannel(channel),
    from: jest.fn(() => mockSelectChain),
  },
}));

jest.mock('@/services/call.service', () => ({
  getGroupCallParticipants: jest.fn((callId: string) => {
    if (callId === 'throw') {
      return Promise.reject(new Error('network'));
    }
    return Promise.resolve(mockSelectData);
  }),
}));

import { useGroupCallParticipants } from '@/features/calls/hooks/useGroupCallParticipants';
import { getGroupCallParticipants } from '@/services/call.service';

describe('useGroupCallParticipants', () => {
  let realtimeHandler: ((payload: unknown) => void) | null = null;

  beforeEach(() => {
    jest.clearAllMocks();
    mockSelectData = [];
    realtimeHandler = null;

    mockSelectChain.select.mockReturnThis();
    mockSelectChain.eq.mockReturnThis();

    mockChannel.on.mockImplementation(
      (
        _event: string,
        _filter: unknown,
        handler: (payload: unknown) => void
      ) => {
        if (_event === 'postgres_changes') {
          realtimeHandler = handler;
        }
        return mockChannel;
      }
    );
  });

  it('charge les participants au montage', async () => {
    mockSelectData = [
      {
        userId: 'user-1',
        role: 'organizer',
        status: 'joined',
        name: 'Alice',
        avatarUrl: null,
      },
    ];

    const { result } = await renderHook(() =>
      useGroupCallParticipants('call-group-1')
    );

    await waitFor(() => {
      expect(result.current.loaded).toBe(true);
    });

    expect(result.current.participants).toHaveLength(1);
    expect(result.current.participants[0].name).toBe('Alice');
  });

  it('met à jour la liste quand un événement Realtime arrive', async () => {
    mockSelectData = [
      {
        userId: 'user-1',
        role: 'organizer',
        status: 'joined',
        name: 'Alice',
        avatarUrl: null,
      },
    ];

    const { result } = await renderHook(() =>
      useGroupCallParticipants('call-group-1')
    );

    await waitFor(() => {
      expect(result.current.participants).toHaveLength(1);
    });

    mockSelectData = [
      ...mockSelectData,
      {
        userId: 'user-2',
        role: 'participant',
        status: 'invited',
        name: 'Bob',
        avatarUrl: null,
      },
    ];

    await act(async () => {
      realtimeHandler?.({ new: { call_id: 'call-group-1', user_id: 'user-2' } });
    });

    await waitFor(() => {
      expect(result.current.participants).toHaveLength(2);
    });
  });

  it('expose une erreur si le chargement échoue', async () => {
    const { result } = await renderHook(() =>
      useGroupCallParticipants('throw')
    );

    await waitFor(() => {
      expect(result.current.error).toBeTruthy();
    });
    expect(result.current.loading).toBe(false);
    expect(result.current.loaded).toBe(false);
    expect(result.current.participants).toHaveLength(0);
  });

  it('conserve la liste précédente en cas d\'erreur de rechargement', async () => {
    mockSelectData = [
      {
        userId: 'user-1',
        role: 'organizer',
        status: 'joined',
        name: 'Alice',
        avatarUrl: null,
      },
    ];

    const { result } = await renderHook(() =>
      useGroupCallParticipants('call-group-1')
    );

    await waitFor(() => {
      expect(result.current.loaded).toBe(true);
    });
    expect(result.current.participants).toHaveLength(1);

    (getGroupCallParticipants as jest.Mock).mockRejectedValueOnce(
      new Error('network')
    );

    await act(async () => {
      realtimeHandler?.({ new: { call_id: 'call-group-1', user_id: 'user-2' } });
    });

    await waitFor(() => {
      expect(result.current.error).toBeTruthy();
    });
    expect(result.current.loaded).toBe(true);
    expect(result.current.loading).toBe(false);
    expect(result.current.participants).toHaveLength(1);
    expect(result.current.participants[0].name).toBe('Alice');
  });

  it('supprime le canal au démontage', async () => {
    const { unmount } = await renderHook(() =>
      useGroupCallParticipants('call-group-1')
    );

    await waitFor(() => {
      expect(mockChannelBuilder).toHaveBeenCalledWith(
        'group-call-participants:call-group-1'
      );
    });

    unmount();

    await waitFor(() => {
      expect(mockRemoveChannel).toHaveBeenCalledWith(mockChannel);
    });
  });
});
