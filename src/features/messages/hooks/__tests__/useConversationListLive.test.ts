import { act, cleanup, renderHook, waitFor } from '@testing-library/react-native';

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

import {
  __resetLiveChannelsForTests,
  openConversationChannel,
} from '@/services/live.service';
import { useConversationListLive } from '@/features/messages/hooks/useConversationListLive';

const MY_ID = 'user-1';
const PEER_ID = 'user-2';
const CONV_ID = 'conv-list-1';

function getMockChannel(name: string): MockChannel {
  const channel = mockChannels.get(name);
  if (!channel) throw new Error(`Canal mock ${name} introuvable`);
  return channel;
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

describe('useConversationListLive', () => {
  beforeEach(() => {
    __resetLiveChannelsForTests();
    mockChannels.clear();
    jest.clearAllMocks();
  });

  afterEach(async () => {
    await cleanup();
  });

  afterAll(() => {
    __resetLiveChannelsForTests();
  });

  it('affiche l indicateur typing d un correspondant', async () => {
    const { result } = await renderHook(() =>
      useConversationListLive([CONV_ID], MY_ID)
    );

    const mockChannel = await waitForChannel(CONV_ID);

    await act(async () => {
      mockChannel.triggerBroadcast('typing', {
        senderId: PEER_ID,
        typing: true,
        name: 'Alice',
      });
    });

    const state = result.current.get(CONV_ID);
    expect(state).toEqual({
      typing: true,
      recording: false,
      senderId: PEER_ID,
      name: 'Alice',
    });
  });

  it('affiche l indicateur recording d un correspondant', async () => {
    const { result } = await renderHook(() =>
      useConversationListLive([CONV_ID], MY_ID)
    );

    const mockChannel = await waitForChannel(CONV_ID);

    await act(async () => {
      mockChannel.triggerBroadcast('recording', {
        senderId: PEER_ID,
        recording: true,
        name: 'Alice',
      });
    });

    const state = result.current.get(CONV_ID);
    expect(state).toEqual({
      typing: false,
      recording: true,
      senderId: PEER_ID,
      name: 'Alice',
    });
  });

  it('efface l indicateur après le TTL', async () => {
    jest.useFakeTimers({ legacyFakeTimers: true });

    const { result } = await renderHook(() =>
      useConversationListLive([CONV_ID], MY_ID)
    );

    const mockChannel = await waitForChannel(CONV_ID);

    await act(async () => {
      mockChannel.triggerBroadcast('typing', {
        senderId: PEER_ID,
        typing: true,
        name: 'Alice',
      });
    });

    expect(result.current.has(CONV_ID)).toBe(true);

    await act(async () => {
      jest.advanceTimersByTime(5100);
    });

    expect(result.current.has(CONV_ID)).toBe(false);

    jest.useRealTimers();
  });

  it('filtre les événements émis par l utilisateur courant', async () => {
    const { result } = await renderHook(() =>
      useConversationListLive([CONV_ID], MY_ID)
    );

    const mockChannel = await waitForChannel(CONV_ID);

    await act(async () => {
      mockChannel.triggerBroadcast('typing', {
        senderId: MY_ID,
        typing: true,
        name: 'Moi',
      });
      mockChannel.triggerBroadcast('recording', {
        senderId: MY_ID,
        recording: true,
        name: 'Moi',
      });
    });

    expect(result.current.has(CONV_ID)).toBe(false);
  });

  it('met à jour l expéditeur et le nom via heartbeat', async () => {
    const { result } = await renderHook(() =>
      useConversationListLive([CONV_ID], MY_ID)
    );

    const mockChannel = await waitForChannel(CONV_ID);

    await act(async () => {
      mockChannel.triggerBroadcast('heartbeat', {
        senderId: PEER_ID,
        typing: true,
        recording: false,
        name: 'Alice',
      });
    });

    const state = result.current.get(CONV_ID);
    expect(state?.senderId).toBe(PEER_ID);
    expect(state?.name).toBe('Alice');
  });

  it('supprime l état quand la conversation sort de la liste', async () => {
    const { result, rerender } = await renderHook(
      ({ ids }: { ids: string[] }) => useConversationListLive(ids, MY_ID),
      { initialProps: { ids: [CONV_ID] } }
    );

    const mockChannel = await waitForChannel(CONV_ID);

    await act(async () => {
      mockChannel.triggerBroadcast('typing', {
        senderId: PEER_ID,
        typing: true,
        name: 'Alice',
      });
    });

    expect(result.current.has(CONV_ID)).toBe(true);

    await act(async () => {
      rerender({ ids: [] });
    });

    expect(result.current.has(CONV_ID)).toBe(false);
  });

  it('respecte la limite MAX_CHANNELS', async () => {
    const ids = Array.from({ length: 25 }, (_, i) => `conv-list-${i}`);

    await renderHook(() => useConversationListLive(ids, MY_ID));

    await waitFor(() => expect(mockChannelBuilder).toHaveBeenCalledTimes(20));

    expect(mockChannelBuilder).toHaveBeenCalledTimes(20);
  });

  it('partage le canal avec une conversation déjà suivie activement', async () => {
    const { result } = await renderHook(() =>
      useConversationListLive([CONV_ID], MY_ID)
    );

    await waitForChannel(CONV_ID);

    // On simule qu'un autre hook s'abonne à la même conversation.
    openConversationChannel(CONV_ID, {
      onTyping: () => {},
      onRecording: () => {},
      onReceipt: () => {},
      onPresence: () => {},
      onHeartbeat: () => {},
      onStatus: () => {},
    });

    expect(mockChannelBuilder).toHaveBeenCalledTimes(1);

    const mockChannel = getMockChannel(`conversation:${CONV_ID}`);

    await act(async () => {
      mockChannel.triggerBroadcast('typing', {
        senderId: PEER_ID,
        typing: true,
        name: 'Alice',
      });
    });

    expect(result.current.get(CONV_ID)?.typing).toBe(true);
  });
});
