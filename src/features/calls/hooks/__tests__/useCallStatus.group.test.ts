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

jest.mock('@/services/call.service', () => ({
  markCallMissed: jest.fn().mockResolvedValue(undefined),
}));

import { useCallStatus } from '@/features/calls/hooks/useCallStatus';

describe('useCallStatus — mode groupe', () => {
  let updateHandler: ((payload: { new: { status: string } }) => void) | null = null;

  beforeEach(() => {
    jest.clearAllMocks();
    updateHandler = null;

    mockChannel.on.mockImplementation(
      (
        _event: string,
        _filter: unknown,
        handler: (payload: { new: { status: string } }) => void
      ) => {
        if (_event === 'postgres_changes') {
          const typedFilter = _filter as { event?: string };
          if (typedFilter.event === 'UPDATE') {
            updateHandler = handler;
          }
        }
        return mockChannel;
      }
    );
  });

  it('ne declenche pas onAccepted quand le statut est accepted', async () => {
    const onAccepted = jest.fn();
    const onTerminal = jest.fn();

    renderHook(() =>
      useCallStatus({
        callId: 'call-1',
        isCaller: false,
        initialStatus: 'ringing',
        onTerminal,
        onAccepted,
        isGroup: true,
      })
    );

    await waitFor(() => {
      expect(mockChannelBuilder).toHaveBeenCalledWith('call-status:call-1');
    });

    await act(async () => {
      updateHandler?.({ new: { status: 'accepted' } });
    });

    expect(onAccepted).not.toHaveBeenCalled();
    expect(onTerminal).not.toHaveBeenCalled();
  });

  it('declenche onTerminal sur un statut terminal', async () => {
    const onTerminal = jest.fn();

    renderHook(() =>
      useCallStatus({
        callId: 'call-1',
        isCaller: false,
        initialStatus: 'ringing',
        onTerminal,
        onAccepted: () => undefined,
        isGroup: true,
      })
    );

    await waitFor(() => {
      expect(mockChannelBuilder).toHaveBeenCalled();
    });

    await act(async () => {
      updateHandler?.({ new: { status: 'ended' } });
    });

    await waitFor(() => {
      expect(onTerminal).toHaveBeenCalledWith('ended');
    });
  });

  it('ne lance pas de timeout de sonnerie', async () => {
    jest.useFakeTimers();
    const onTerminal = jest.fn();

    renderHook(() =>
      useCallStatus({
        callId: 'call-1',
        isCaller: true,
        initialStatus: 'ringing',
        onTerminal,
        onAccepted: () => undefined,
        isGroup: true,
      })
    );

    jest.advanceTimersByTime(46_000);

    const { markCallMissed } = require('@/services/call.service');
    expect(markCallMissed).not.toHaveBeenCalled();
    jest.useRealTimers();
  });
});
