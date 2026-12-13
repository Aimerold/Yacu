import { act, renderHook, waitFor } from '@testing-library/react-native';

const mockSetActiveConversationId = jest.fn();
const mockDismissNotificationsByConversationId = jest.fn();

jest.mock('@/lib/active-conversation', () => ({
  setActiveConversationId: (id: string | null) =>
    mockSetActiveConversationId(id),
}));

jest.mock('@/lib/notifications', () => ({
  dismissNotificationsByConversationId: (id: string) =>
    mockDismissNotificationsByConversationId(id),
}));

import { useActiveConversation } from '@/hooks/useActiveConversation';

describe('useActiveConversation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('déclare la conversation active et supprime les notifications correspondantes', async () => {
    const { unmount } = await renderHook(() =>
      useActiveConversation('conv-1')
    );

    expect(mockSetActiveConversationId).toHaveBeenCalledWith('conv-1');
    expect(mockDismissNotificationsByConversationId).toHaveBeenCalledWith(
      'conv-1'
    );

    await act(async () => {
      unmount();
    });

    await waitFor(() => {
      expect(mockSetActiveConversationId).toHaveBeenLastCalledWith(null);
    });
  });

  it('ne supprime rien si aucune conversation n est fournie', async () => {
    await renderHook(() => useActiveConversation(undefined));

    expect(mockSetActiveConversationId).toHaveBeenCalledWith(null);
    expect(mockDismissNotificationsByConversationId).not.toHaveBeenCalled();
  });
});
