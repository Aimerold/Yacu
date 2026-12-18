import { act, cleanup, renderHook, waitFor } from '@testing-library/react-native';
import { AppState } from 'react-native';

type BroadcastMessage = { payload: unknown };
type BroadcastHandler = (message: BroadcastMessage) => void;

type MockChannel = {
  name: string;
  on: jest.Mock;
  subscribe: jest.Mock;
  send: jest.Mock;
  triggerBroadcast: (event: string, payload: unknown) => void;
  triggerStatus: (status: string) => void;
};

const mockChannels = new Map<string, MockChannel>();
const mockRemoveChannel = jest.fn().mockResolvedValue(undefined);

const createMockChannel = (name: string): MockChannel => {
  const handlers = new Map<string, BroadcastHandler[]>();
  let statusCallback: ((status: string) => void) | undefined;
  let subscribed = false;

  const channel: MockChannel = {
    name,
    on: jest.fn(
      (
        _type: string,
        filter: { event?: string } | undefined,
        handler: BroadcastHandler
      ) => {
        const key = filter?.event ?? _type;
        const list = handlers.get(key) ?? [];
        list.push(handler);
        handlers.set(key, list);
        return channel;
      }
    ),
    subscribe: jest.fn((callback: (status: string) => void) => {
      statusCallback = callback;
      subscribed = true;
      callback('SUBSCRIBED');
      return channel;
    }),
    send: jest.fn(
      ({ event, payload }: { type: string; event: string; payload: unknown }) => {
        if (!subscribed) return;
        handlers.get(event)?.forEach((handler) => handler({ payload }));
      }
    ),
    triggerBroadcast: (event: string, payload: unknown) => {
      handlers.get(event)?.forEach((handler) => handler({ payload }));
    },
    triggerStatus: (status: string) => {
      statusCallback?.(status);
    },
  };

  return channel;
};

const mockChannelBuilder = jest.fn((...args: unknown[]) => {
  const name = args[0] as string;
  const channel = createMockChannel(name);
  mockChannels.set(name, channel);
  return channel;
});

jest.mock('@/lib/supabase', () => ({
  supabase: {
    channel: (...args: unknown[]) => mockChannelBuilder(...args),
    removeChannel: (channel: unknown) => mockRemoveChannel(channel),
  },
}));

jest.mock('@/services/receipt.service', () => ({
  getPeerReceipts: jest.fn().mockResolvedValue(null),
}));

import {
  __resetLiveChannelsForTests,
} from '@/services/live.service';
import { useConversationLive } from '@/features/messages/hooks/useConversationLive';

const CONV_ID = 'conv-live-1';
const MY_ID = 'user-1';
const PEER_ID = 'user-2';
const MY_NAME = 'Moi';

function getMockChannel(name: string): MockChannel {
  const channel = mockChannels.get(name);
  if (!channel) throw new Error(`Canal mock ${name} introuvable`);
  return channel;
}

function uniqueConvId(suffix: string): string {
  return `${CONV_ID}-${suffix}`;
}

async function waitForChannel(convId: string): Promise<MockChannel> {
  await waitFor(() =>
    expect(mockChannelBuilder).toHaveBeenCalledWith(
      `conversation:${convId}`,
      { config: { private: true } }
    )
  );
  return getMockChannel(`conversation:${convId}`);
}

describe('useConversationLive', () => {
  beforeEach(() => {
    __resetLiveChannelsForTests();
    mockChannels.clear();
    jest.clearAllMocks();

    jest.spyOn(AppState, 'addEventListener').mockImplementation(
      () => {
        return { remove: jest.fn() } as unknown as ReturnType<
          typeof AppState.addEventListener
        >;
      }
    );
    (AppState as unknown as { currentState: string }).currentState = 'active';
  });

  afterEach(async () => {
    await cleanup();
  });

  afterAll(() => {
    __resetLiveChannelsForTests();
    jest.restoreAllMocks();
  });

  it('envoie un événement typing avec senderId et name', async () => {
    const convId = uniqueConvId('typing');
    const { result } = await renderHook(() =>
      useConversationLive({
        conversationId: convId,
        typingEnabled: true,
        myId: MY_ID,
        myName: MY_NAME,
      })
    );

    const mockChannel = await waitForChannel(convId);

    await act(async () => {
      result.current.notifyTyping();
    });

    expect(mockChannel.send).toHaveBeenCalledWith({
      type: 'broadcast',
      event: 'typing',
      payload: { typing: true, senderId: MY_ID, name: MY_NAME },
    });
  });

  it("n'envoie pas typing si typing_indicator_enabled est désactivé", async () => {
    const convId = uniqueConvId('no-typing');
    const { result } = await renderHook(() =>
      useConversationLive({
        conversationId: convId,
        typingEnabled: false,
        myId: MY_ID,
        myName: MY_NAME,
      })
    );

    const mockChannel = await waitForChannel(convId);

    await act(async () => {
      result.current.notifyTyping();
    });

    expect(
      mockChannel.send.mock.calls.some((call) => call[0].event === 'typing')
    ).toBe(false);
  });

  it('envoie un événement recording indépendamment du réglage typing', async () => {
    const convId = uniqueConvId('recording');
    const { result } = await renderHook(() =>
      useConversationLive({
        conversationId: convId,
        typingEnabled: false,
        myId: MY_ID,
        myName: MY_NAME,
      })
    );

    const mockChannel = await waitForChannel(convId);

    await act(async () => {
      result.current.notifyRecording(true);
    });

    expect(mockChannel.send).toHaveBeenCalledWith({
      type: 'broadcast',
      event: 'recording',
      payload: { recording: true, senderId: MY_ID, name: MY_NAME },
    });
  });

  it('filtre ses propres événements typing et recording', async () => {
    const convId = uniqueConvId('filter-own');
    const { result } = await renderHook(() =>
      useConversationLive({
        conversationId: convId,
        typingEnabled: true,
        myId: MY_ID,
        myName: MY_NAME,
      })
    );

    const mockChannel = await waitForChannel(convId);

    await act(async () => {
      mockChannel.triggerBroadcast('typing', {
        senderId: MY_ID,
        typing: true,
        name: MY_NAME,
      });
      mockChannel.triggerBroadcast('recording', {
        senderId: MY_ID,
        recording: true,
        name: MY_NAME,
      });
    });

    expect(result.current.peerTyping).toBe(false);
    expect(result.current.peerRecording).toBe(false);
  });

  it('affiche les indicateurs du correspondant', async () => {
    const convId = uniqueConvId('peer');
    const { result } = await renderHook(() =>
      useConversationLive({
        conversationId: convId,
        typingEnabled: true,
        myId: MY_ID,
        myName: MY_NAME,
      })
    );

    const mockChannel = await waitForChannel(convId);

    await act(async () => {
      mockChannel.triggerBroadcast('typing', {
        senderId: PEER_ID,
        typing: true,
        name: 'Alice',
      });
    });

    expect(result.current.peerTyping).toBe(true);

    await act(async () => {
      mockChannel.triggerBroadcast('recording', {
        senderId: PEER_ID,
        recording: true,
        name: 'Alice',
      });
    });

    expect(result.current.peerRecording).toBe(true);
  });

  it('envoie un heartbeat périodique pendant l activité', async () => {
    jest.useFakeTimers({ legacyFakeTimers: true });

    const convId = uniqueConvId('heartbeat-active');
    const { result } = await renderHook(() =>
      useConversationLive({
        conversationId: convId,
        typingEnabled: true,
        myId: MY_ID,
        myName: MY_NAME,
      })
    );

    const mockChannel = await waitForChannel(convId);

    await act(async () => {
      result.current.notifyRecording(true);
    });

    const heartbeatCountBefore = mockChannel.send.mock.calls.filter(
      (call) => call[0].event === 'heartbeat'
    ).length;

    await act(async () => {
      jest.advanceTimersByTime(3100);
    });

    const heartbeatCountAfter = mockChannel.send.mock.calls.filter(
      (call) => call[0].event === 'heartbeat'
    ).length;

    expect(heartbeatCountAfter).toBeGreaterThan(heartbeatCountBefore);

    jest.useRealTimers();
  });

  it("n'envoie pas de heartbeat périodique en l'absence d'activité", async () => {
    jest.useFakeTimers({ legacyFakeTimers: true });

    const convId = uniqueConvId('heartbeat-idle');
    await renderHook(() =>
      useConversationLive({
        conversationId: convId,
        typingEnabled: true,
        myId: MY_ID,
        myName: MY_NAME,
      })
    );

    const mockChannel = await waitForChannel(convId);

    await act(async () => {
      jest.advanceTimersByTime(10000);
    });

    expect(
      mockChannel.send.mock.calls.some((call) => call[0].event === 'heartbeat')
    ).toBe(false);

    jest.useRealTimers();
  });

  it('envoie typing false et heartbeat au démontage si une activité était en cours', async () => {
    const convId = uniqueConvId('unmount');
    const { result, unmount } = await renderHook(() =>
      useConversationLive({
        conversationId: convId,
        typingEnabled: true,
        myId: MY_ID,
        myName: MY_NAME,
      })
    );

    const mockChannel = await waitForChannel(convId);

    await act(async () => {
      result.current.notifyTyping();
    });

    mockChannel.send.mockClear();

    await act(async () => {
      unmount();
    });

    expect(mockChannel.send).toHaveBeenCalledWith({
      type: 'broadcast',
      event: 'typing',
      payload: { typing: false, senderId: MY_ID, name: MY_NAME },
    });
    expect(mockChannel.send).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'heartbeat' })
    );
  });

  it('reset les indicateurs du correspondant à la reconnexion SUBSCRIBED', async () => {
    const convId = uniqueConvId('subscribed-reset');
    const { result } = await renderHook(() =>
      useConversationLive({
        conversationId: convId,
        typingEnabled: true,
        myId: MY_ID,
        myName: MY_NAME,
      })
    );

    const mockChannel = await waitForChannel(convId);

    await act(async () => {
      mockChannel.triggerBroadcast('typing', {
        senderId: PEER_ID,
        typing: true,
        name: 'Alice',
      });
    });

    expect(result.current.peerTyping).toBe(true);

    await act(async () => {
      mockChannel.triggerStatus('SUBSCRIBED');
    });

    expect(result.current.peerTyping).toBe(false);
  });
});
