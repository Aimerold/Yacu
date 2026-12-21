import { renderHook, act, waitFor } from '@testing-library/react-native';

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
  },
}));

jest.mock('@/services/call.service', () => ({
  markCallMissed: jest.fn().mockResolvedValue(undefined),
}));

const mockDismissNotificationsByCallId = jest.fn().mockResolvedValue(undefined);

jest.mock('@/lib/notifications', () => ({
  dismissNotificationsByCallId: (callId: string) =>
    mockDismissNotificationsByCallId(callId),
}));

// Le hook appelle dismissNotificationsByCallId ; le mock est configuré ci-dessus.
// import { dismissNotificationsByCallId } from '@/lib/notifications';
import { markCallMissed } from '@/services/call.service';
import { useCallStatus } from '@/features/calls/hooks/useCallStatus';

describe('useCallStatus', () => {
  let payloadHandler: ((payload: { new: { status: string } }) => void) | null =
    null;

  beforeEach(() => {
    jest.clearAllMocks();
    payloadHandler = null;

    mockChannel.on.mockImplementation(
      (
        _event: string,
        _filter: unknown,
        handler: (payload: { new: { status: string } }) => void
      ) => {
        payloadHandler = handler;
        return mockChannel;
      }
    );
  });

  it('expose le statut initial et déclenche accepted', async () => {
    const onTerminal = jest.fn();
    const onAccepted = jest.fn();

    const { result } = await renderHook(() =>
      useCallStatus({
        callId: 'call-1',
        isCaller: false,
        initialStatus: 'ringing',
        onTerminal,
        onAccepted,
      })
    );

    expect(result.current.callStatus).toBe('ringing');
    expect(result.current.hasAccepted).toBe(false);

    await act(async () => {
      payloadHandler?.({ new: { status: 'accepted' } });
    });

    expect(result.current.callStatus).toBe('accepted');
    expect(result.current.hasAccepted).toBe(true);
    expect(onAccepted).toHaveBeenCalled();
    await waitFor(() => {
      expect(mockDismissNotificationsByCallId).toHaveBeenCalledWith('call-1');
    });
  });

  it('supprime la notification quand le statut devient terminal', async () => {
    const onTerminal = jest.fn();
    const onAccepted = jest.fn();

    await renderHook(() =>
      useCallStatus({
        callId: 'call-1',
        isCaller: false,
        initialStatus: 'ringing',
        onTerminal,
        onAccepted,
      })
    );

    await act(async () => {
      payloadHandler?.({ new: { status: 'declined' } });
    });

    await waitFor(() => {
      expect(mockDismissNotificationsByCallId).toHaveBeenCalledWith('call-1');
    });
  });

  it('déclenche onTerminal pour un statut terminal', async () => {
    const onTerminal = jest.fn();
    const onAccepted = jest.fn();

    const { result } = await renderHook(() =>
      useCallStatus({
        callId: 'call-1',
        isCaller: false,
        initialStatus: 'ringing',
        onTerminal,
        onAccepted,
      })
    );

    await act(async () => {
      payloadHandler?.({ new: { status: 'declined' } });
    });

    expect(result.current.callStatus).toBe('declined');
    expect(onTerminal).toHaveBeenCalledWith('declined');
    expect(onAccepted).not.toHaveBeenCalled();
  });

  it('traite ongoing comme un statut actif, ni terminal ni accepté', async () => {
    const onTerminal = jest.fn();
    const onAccepted = jest.fn();

    const { result } = await renderHook(() =>
      useCallStatus({
        callId: 'call-1',
        isCaller: false,
        initialStatus: 'ringing',
        onTerminal,
        onAccepted,
      })
    );

    await act(async () => {
      payloadHandler?.({ new: { status: 'ongoing' } });
    });

    expect(result.current.callStatus).toBe('ongoing');
    expect(result.current.hasAccepted).toBe(false);
    expect(onTerminal).not.toHaveBeenCalled();
    expect(onAccepted).not.toHaveBeenCalled();
    expect(mockDismissNotificationsByCallId).not.toHaveBeenCalled();
  });

  it("marque l'appel manqué après le timeout pour l'appelant", async () => {
    jest.useFakeTimers({ legacyFakeTimers: true });

    await renderHook(() =>
      useCallStatus({
        callId: 'call-1',
        isCaller: true,
        initialStatus: 'ringing',
        onTerminal: jest.fn(),
        onAccepted: jest.fn(),
      })
    );

    await act(async () => {
      jest.advanceTimersByTime(46_000);
    });

    await waitFor(() => {
      expect(markCallMissed).toHaveBeenCalledWith('call-1', 'timeout');
    });

    jest.useRealTimers();
  });

  it('supprime le canal au démontage', async () => {
    const { unmount } = await renderHook(() =>
      useCallStatus({
        callId: 'call-1',
        isCaller: false,
        initialStatus: 'ringing',
        onTerminal: jest.fn(),
        onAccepted: jest.fn(),
      })
    );

    expect(mockChannelBuilder).toHaveBeenCalledWith('call-status:call-1');

    await unmount();

    expect(mockRemoveChannel).toHaveBeenCalledWith(mockChannel);
  });

  it('synchronise callStatus et hasAccepted quand initialStatus arrive après le montage', async () => {
    const onTerminal = jest.fn();
    const onAccepted = jest.fn();

    let currentInitialStatus: string | null = null;

    const { result, rerender } = await renderHook(() =>
      useCallStatus({
        callId: 'call-1',
        isCaller: false,
        initialStatus: currentInitialStatus,
        onTerminal,
        onAccepted,
      })
    );

    expect(result.current.callStatus).toBeNull();
    expect(result.current.hasAccepted).toBe(false);

    currentInitialStatus = 'ringing';
    await act(async () => {
      rerender(undefined as never);
    });

    expect(result.current.callStatus).toBe('ringing');
    expect(result.current.hasAccepted).toBe(false);

    currentInitialStatus = 'accepted';
    await act(async () => {
      rerender(undefined as never);
    });

    expect(result.current.callStatus).toBe('accepted');
    expect(result.current.hasAccepted).toBe(true);
    expect(onAccepted).toHaveBeenCalled();
    expect(onTerminal).not.toHaveBeenCalled();
  });

  it('ne marque pas manqué un appel déjà accepté', async () => {
    jest.useFakeTimers({ legacyFakeTimers: true });

    const { result } = await renderHook(() =>
      useCallStatus({
        callId: 'call-1',
        isCaller: true,
        initialStatus: 'ringing',
        onTerminal: jest.fn(),
        onAccepted: jest.fn(),
      })
    );

    // L'appel est accepté avant la fin du timeout.
    await act(async () => {
      payloadHandler?.({ new: { status: 'accepted' } });
    });

    expect(result.current.callStatus).toBe('accepted');
    expect(result.current.hasAccepted).toBe(true);

    await act(async () => {
      jest.advanceTimersByTime(46_000);
    });

    expect(markCallMissed).not.toHaveBeenCalled();

    jest.useRealTimers();
  });

  it('réinitialise le statut Realtime quand le callId change', async () => {
    const onTerminal = jest.fn();
    const onAccepted = jest.fn();

    let currentCallId = 'call-1';
    let currentInitialStatus: string | null = 'accepted';

    const { result, rerender } = await renderHook(() =>
      useCallStatus({
        callId: currentCallId,
        isCaller: false,
        initialStatus: currentInitialStatus,
        onTerminal,
        onAccepted,
      })
    );

    expect(result.current.callStatus).toBe('accepted');
    expect(result.current.hasAccepted).toBe(true);
    expect(onAccepted).toHaveBeenCalledTimes(1);

    currentCallId = 'call-2';
    currentInitialStatus = null;

    await act(async () => {
      rerender(undefined as never);
    });

    expect(result.current.callStatus).toBeNull();
    expect(result.current.hasAccepted).toBe(false);
    expect(onAccepted).toHaveBeenCalledTimes(1);
  });
});
