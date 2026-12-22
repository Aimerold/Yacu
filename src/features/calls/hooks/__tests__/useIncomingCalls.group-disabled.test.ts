import { renderHook, waitFor } from '@testing-library/react-native';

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

jest.mock('@/lib/active-call', () => ({
  getActiveCallId: () => null,
}));

jest.mock('@/features/calls/config', () => ({
  GROUP_CALLS_ENABLED: false,
  CALL_RINGING_TIMEOUT_SECONDS: 45,
}));

import { useIncomingCalls } from '@/features/calls/hooks/useIncomingCalls';

describe('useIncomingCalls — invitations de groupe désactivées', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('ne crée pas le canal de groupe quand le flag est false', async () => {
    await renderHook(() => useIncomingCalls());

    await waitFor(() => {
      expect(mockChannelBuilder).toHaveBeenCalledWith('incoming-calls:user-1');
    });

    expect(mockChannelBuilder).not.toHaveBeenCalledWith(
      'incoming-group-invitations:user-1'
    );
  });
});
