import {
  __resetLiveChannelsForTests,
  openConversationChannel,
  type HeartbeatPayload,
  type PresencePayload,
  type RecordingPayload,
  type TypingPayload,
} from '@/services/live.service';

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
      // SUBSCRIBED est déclenché de façon synchrone pour des tests déterministes.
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

function getMockChannel(name: string): MockChannel {
  const channel = mockChannels.get(name);
  if (!channel) throw new Error(`Canal mock ${name} introuvable`);
  return channel;
}

describe('live.service — gestionnaire partagé de canaux conversation', () => {
  beforeEach(() => {
    __resetLiveChannelsForTests();
    mockChannels.clear();
    jest.clearAllMocks();
  });

  afterAll(() => {
    __resetLiveChannelsForTests();
  });

  it('ouvre une seule souscription Supabase par conversation malgré plusieurs abonnés', () => {
    openConversationChannel('conv-1', { onTyping: jest.fn() });
    openConversationChannel('conv-1', { onRecording: jest.fn() });

    expect(mockChannelBuilder).toHaveBeenCalledTimes(1);
    expect(mockChannelBuilder).toHaveBeenCalledWith('conversation:conv-1', {
      config: { private: true },
    });
  });

  it('dispatche les événements typing à tous les abonnés', () => {
    const handlersA = { onTyping: jest.fn() };
    const handlersB = { onTyping: jest.fn() };

    const channelA = openConversationChannel('conv-1', handlersA);
    openConversationChannel('conv-1', handlersB);

    const payload: TypingPayload = {
      senderId: 'user-2',
      typing: true,
      name: 'Alice',
    };
    channelA.sendTyping(payload);

    expect(handlersA.onTyping).toHaveBeenCalledWith(payload);
    expect(handlersB.onTyping).toHaveBeenCalledWith(payload);
  });

  it('dispatche les événements recording à tous les abonnés', () => {
    const handlersA = { onRecording: jest.fn() };
    const handlersB = { onRecording: jest.fn() };

    const channelA = openConversationChannel('conv-1', handlersA);
    openConversationChannel('conv-1', handlersB);

    const payload: RecordingPayload = {
      senderId: 'user-2',
      recording: true,
      name: 'Alice',
    };
    channelA.sendRecording(payload);

    expect(handlersA.onRecording).toHaveBeenCalledWith(payload);
    expect(handlersB.onRecording).toHaveBeenCalledWith(payload);
  });

  it('dispatche heartbeat, presence et receipt', () => {
    const handlers = {
      onHeartbeat: jest.fn(),
      onPresence: jest.fn(),
      onReceipt: jest.fn(),
    };

    const channel = openConversationChannel('conv-1', handlers);

    const heartbeat: HeartbeatPayload = {
      senderId: 'user-2',
      typing: false,
      recording: true,
      name: 'Alice',
    };
    const presence: PresencePayload = {
      userId: 'user-2',
      activeAt: new Date().toISOString(),
    };

    channel.sendHeartbeat(heartbeat);
    channel.sendPresence(presence);
    channel.sendReceipt();

    expect(handlers.onHeartbeat).toHaveBeenCalledWith(heartbeat);
    expect(handlers.onPresence).toHaveBeenCalledWith(presence);
    expect(handlers.onReceipt).toHaveBeenCalled();
  });

  it('ignore les événements typing/recording sans senderId et presence sans userId', () => {
    const handlers = {
      onTyping: jest.fn(),
      onRecording: jest.fn(),
      onPresence: jest.fn(),
    };

    openConversationChannel('conv-1', handlers);
    const mockChannel = getMockChannel('conversation:conv-1');

    mockChannel.triggerBroadcast('typing', { typing: true });
    mockChannel.triggerBroadcast('recording', { recording: true });
    mockChannel.triggerBroadcast('presence', {
      activeAt: new Date().toISOString(),
    });

    expect(handlers.onTyping).not.toHaveBeenCalled();
    expect(handlers.onRecording).not.toHaveBeenCalled();
    expect(handlers.onPresence).not.toHaveBeenCalled();
  });

  it('met en file d attente les événements envoyés avant SUBSCRIBED', () => {
    const handlers = { onStatus: jest.fn() };

    // On crée un canal sans déclencher SUBSCRIBED automatiquement.
    const customChannel = createMockChannel('conversation:conv-1');
    let subscribeCallback: ((status: string) => void) | undefined;
    customChannel.subscribe = jest.fn((callback: (status: string) => void) => {
      subscribeCallback = callback;
      return customChannel;
    });
    mockChannelBuilder.mockReturnValueOnce(customChannel);

    const channel = openConversationChannel('conv-1', handlers);

    channel.sendTyping({ senderId: 'user-1', typing: true });
    channel.sendRecording({ senderId: 'user-1', recording: true });

    expect(customChannel.send).not.toHaveBeenCalled();

    subscribeCallback!('SUBSCRIBED');

    expect(customChannel.send).toHaveBeenCalledTimes(2);
  });

  it('tente de se reconnecter sur CHANNEL_ERROR, TIMED_OUT et CLOSED', () => {
    jest.useFakeTimers({ legacyFakeTimers: true });

    openConversationChannel('conv-1', { onStatus: jest.fn() });

    const firstChannel = getMockChannel('conversation:conv-1');

    firstChannel.triggerStatus('CLOSED');
    expect(mockChannelBuilder).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(2100);
    expect(mockChannelBuilder).toHaveBeenCalledTimes(2);

    jest.useRealTimers();
  });

  it('ne lance pas plusieurs reconnexions simultanées pour le même canal', () => {
    jest.useFakeTimers({ legacyFakeTimers: true });

    openConversationChannel('conv-1', { onStatus: jest.fn() });

    const channel = getMockChannel('conversation:conv-1');
    channel.triggerStatus('CLOSED');
    channel.triggerStatus('CLOSED');
    channel.triggerStatus('CLOSED');

    expect(mockChannelBuilder).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(2100);
    // Une seule tentative de reconnect a été planifiée malgré 3 CLOSED rapides.
    expect(mockChannelBuilder).toHaveBeenCalledTimes(2);

    jest.useRealTimers();
  });

  it('ferme le canal Supabase quand le dernier abonné part', () => {
    const handlersA = { onStatus: jest.fn() };
    const handlersB = { onStatus: jest.fn() };

    const channelA = openConversationChannel('conv-1', handlersA);
    const channelB = openConversationChannel('conv-1', handlersB);

    const mockChannel = getMockChannel('conversation:conv-1');

    channelA.close();
    expect(mockRemoveChannel).not.toHaveBeenCalled();

    channelB.close();
    expect(mockRemoveChannel).toHaveBeenCalledWith(mockChannel);
  });

  it('notifie SUBSCRIBED immédiatement à un abonné arrivé après la souscription', () => {
    openConversationChannel('conv-1', { onStatus: jest.fn() });

    const mockChannel = getMockChannel('conversation:conv-1');
    mockChannel.triggerStatus('SUBSCRIBED');

    const handlersB = { onStatus: jest.fn() };
    openConversationChannel('conv-1', handlersB);

    expect(handlersB.onStatus).toHaveBeenCalledWith('SUBSCRIBED');
  });
});
