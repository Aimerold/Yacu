let mockPlatformOS = 'ios';

const mockUpsert = jest.fn();
const mockDelete = jest.fn();
const mockGetSession = jest.fn();
const mockFrom = jest.fn().mockImplementation((table: string) => {
  if (table === 'push_tokens') {
    return {
      upsert: mockUpsert,
      delete: () => ({ eq: mockDelete }),
    };
  }
  return {};
});

jest.mock('@/lib/supabase', () => ({
  supabase: {
    auth: { getSession: () => mockGetSession() },
    from: (...args: unknown[]) => mockFrom(...args),
  },
}));

const mockSetItem = jest.fn().mockResolvedValue(undefined);
const mockGetItem = jest.fn().mockResolvedValue(null);
const mockRemoveItem = jest.fn().mockResolvedValue(undefined);

jest.mock('@react-native-async-storage/async-storage', () => ({
  setItem: (...args: unknown[]) => mockSetItem(...args),
  getItem: (...args: unknown[]) => mockGetItem(...args),
  removeItem: (...args: unknown[]) => mockRemoveItem(...args),
}));

const mockGetExpoPushTokenAsync = jest.fn();
const mockGetPermissionsAsync = jest.fn();
const mockRequestPermissionsAsync = jest.fn();
const mockSetNotificationHandler = jest.fn();
const mockSetNotificationChannelAsync = jest.fn();
const mockAddPushTokenListener = jest.fn();
const mockGetLastNotificationResponseAsync = jest.fn();
const mockGetPresentedNotificationsAsync = jest.fn();
const mockDismissNotificationAsync = jest.fn();
const mockAddNotificationResponseReceivedListener = jest.fn();

jest.mock('expo-notifications', () => ({
  getExpoPushTokenAsync: () => mockGetExpoPushTokenAsync(),
  getPermissionsAsync: () => mockGetPermissionsAsync(),
  requestPermissionsAsync: () => mockRequestPermissionsAsync(),
  setNotificationHandler: (handler: unknown) =>
    mockSetNotificationHandler(handler),
  setNotificationChannelAsync: (id: string, options: unknown) =>
    mockSetNotificationChannelAsync(id, options),
  addPushTokenListener: (handler: unknown) => mockAddPushTokenListener(handler),
  getLastNotificationResponseAsync: () => mockGetLastNotificationResponseAsync(),
  getPresentedNotificationsAsync: () => mockGetPresentedNotificationsAsync(),
  dismissNotificationAsync: (identifier: string) => mockDismissNotificationAsync(identifier),
  addNotificationResponseReceivedListener: (handler: unknown) =>
    mockAddNotificationResponseReceivedListener(handler),
}));

jest.mock('expo-constants', () => ({
  expoConfig: {
    extra: { eas: { projectId: 'test-project-id' } },
  },
}));

jest.mock('expo-device', () => ({
  isDevice: true,
}));

jest.mock('react-native', () => ({
  Platform: {
    get OS() {
      return mockPlatformOS;
    },
    select: jest.fn(),
  },
}));


import {
  deletePushToken,
  dismissNotificationsByCallId,
  dismissNotificationsByConversationId,
  getLastNotificationResponse,
  getStoredPushToken,
  initializeNotifications,
  parseNotificationData,
  registerAndSavePushToken,
  replacePushToken,
  savePushToken,
  unregisterStoredPushToken,
} from '@/lib/notifications';

describe('notifications lib', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetSession.mockResolvedValue({
      data: { session: { user: { id: 'user-1' } } },
      error: null,
    });
  });

  describe('savePushToken', () => {
    it('enregistre le token pour l utilisateur connecte', async () => {
      mockUpsert.mockResolvedValue({ error: null });

      await savePushToken('', 'token-1');

      expect(mockUpsert).toHaveBeenCalledWith(
        {
          user_id: 'user-1',
          token: 'token-1',
          platform: 'ios',
        },
        { onConflict: 'token' }
      );
    });

    it('echoue si aucune session active', async () => {
      mockGetSession.mockResolvedValue({
        data: { session: null },
        error: null,
      });

      await expect(savePushToken('', 'token-1')).rejects.toThrow(
        'Session invalide'
      );
    });

    it('ne fait rien si le token est vide', async () => {
      await savePushToken('', '');
      expect(mockUpsert).not.toHaveBeenCalled();
    });
  });

  describe('registerAndSavePushToken', () => {
    it('enregistre un nouveau token apres permission accordee', async () => {
      mockGetPermissionsAsync.mockResolvedValue({ status: 'granted' });
      mockGetExpoPushTokenAsync.mockResolvedValue({ data: 'new-token' });
      mockUpsert.mockResolvedValue({ error: null });
      mockGetItem.mockResolvedValue(null);

      await registerAndSavePushToken();

      expect(mockGetExpoPushTokenAsync).toHaveBeenCalled();
      expect(mockUpsert).toHaveBeenCalledWith(
        expect.objectContaining({ token: 'new-token' }),
        { onConflict: 'token' }
      );
      expect(mockSetItem).toHaveBeenCalledWith(
        'yacu.expo_push_token',
        'new-token'
      );
    });

    it('ne fait rien si la permission est refusee', async () => {
      mockGetPermissionsAsync.mockResolvedValue({ status: 'denied' });
      mockRequestPermissionsAsync.mockResolvedValue({ status: 'denied' });

      await registerAndSavePushToken();

      expect(mockGetExpoPushTokenAsync).not.toHaveBeenCalled();
      expect(mockUpsert).not.toHaveBeenCalled();
    });
  });

  describe('replacePushToken', () => {
    it('supprime l ancien token et enregistre le nouveau', async () => {
      mockGetItem.mockResolvedValue('old-token');
      mockDelete.mockResolvedValue({ error: null });
      mockUpsert.mockResolvedValue({ error: null });

      await replacePushToken('new-token');

      expect(mockDelete).toHaveBeenCalledWith('token', 'old-token');
      expect(mockUpsert).toHaveBeenCalledWith(
        expect.objectContaining({ token: 'new-token' }),
        { onConflict: 'token' }
      );
      expect(mockSetItem).toHaveBeenCalledWith(
        'yacu.expo_push_token',
        'new-token'
      );
    });

    it('n essaie pas de supprimer si le token est identique', async () => {
      mockGetItem.mockResolvedValue('same-token');
      mockUpsert.mockResolvedValue({ error: null });

      await replacePushToken('same-token');

      expect(mockDelete).not.toHaveBeenCalled();
    });
  });

  describe('deletePushToken', () => {
    it('supprime le token en base', async () => {
      mockDelete.mockResolvedValue({ error: null });

      await deletePushToken('token-to-delete');

      expect(mockDelete).toHaveBeenCalledWith('token', 'token-to-delete');
    });
  });

  describe('unregisterStoredPushToken', () => {
    it('supprime le token local et distant', async () => {
      mockGetItem.mockResolvedValue('stored-token');
      mockDelete.mockResolvedValue({ error: null });

      await unregisterStoredPushToken();

      expect(mockDelete).toHaveBeenCalledWith('token', 'stored-token');
      expect(mockRemoveItem).toHaveBeenCalledWith('yacu.expo_push_token');
    });

    it('ne fait rien si aucun token stocke', async () => {
      mockGetItem.mockResolvedValue(null);

      await unregisterStoredPushToken();

      expect(mockDelete).not.toHaveBeenCalled();
    });
  });

  describe('getStoredPushToken', () => {
    it('retourne le token stocke', async () => {
      mockGetItem.mockResolvedValue('stored-token');

      const token = await getStoredPushToken();

      expect(token).toBe('stored-token');
    });
  });

  describe('initializeNotifications', () => {
    it('configure le handler et les canaux Android', async () => {
      mockPlatformOS = 'android';

      await initializeNotifications();

      expect(mockSetNotificationHandler).toHaveBeenCalled();
      expect(mockSetNotificationChannelAsync).toHaveBeenCalledWith(
        'messages',
        expect.any(Object)
      );
      expect(mockSetNotificationChannelAsync).toHaveBeenCalledWith(
        'calls',
        expect.any(Object)
      );
    });
  });

  describe('parseNotificationData', () => {
    it('valide les donnees d une notification', () => {
      expect(
        parseNotificationData({
          type: 'message',
          conversationId: 'conv-1',
        })
      ).toEqual({
        type: 'message',
        callId: undefined,
        conversationId: 'conv-1',
      });
    });

    it('retourne null pour des donnees invalides', () => {
      expect(parseNotificationData(null)).toBeNull();
      expect(parseNotificationData('string')).toBeNull();
      expect(parseNotificationData(42)).toBeNull();
    });
  });

  describe('getLastNotificationResponse', () => {
    it('retourne les donnees de la derniere notification', async () => {
      mockGetLastNotificationResponseAsync.mockResolvedValue({
        notification: {
          request: {
            content: {
              data: { type: 'message', conversationId: 'conv-1' },
            },
          },
        },
      });

      const data = await getLastNotificationResponse();

      expect(data).toEqual({
        type: 'message',
        callId: undefined,
        conversationId: 'conv-1',
      });
    });
  });

  describe('dismissNotificationsByConversationId', () => {
    it('supprime uniquement les notifications de la conversation cible', async () => {
      mockGetPresentedNotificationsAsync.mockResolvedValue([
        {
          request: {
            identifier: 'notif-1',
            content: {
              data: { type: 'message', conversationId: 'conv-1' },
            },
          },
        },
        {
          request: {
            identifier: 'notif-2',
            content: {
              data: { type: 'message', conversationId: 'conv-2' },
            },
          },
        },
        {
          request: {
            identifier: 'notif-3',
            content: {
              data: { type: 'incoming_call', callId: 'call-1', conversationId: 'conv-1' },
            },
          },
        },
      ]);

      await dismissNotificationsByConversationId('conv-1');

      expect(mockDismissNotificationAsync).toHaveBeenCalledTimes(1);
      expect(mockDismissNotificationAsync).toHaveBeenCalledWith('notif-1');
    });
  });

  describe('dismissNotificationsByCallId', () => {
    it('supprime uniquement les notifications d appel cible', async () => {
      mockGetPresentedNotificationsAsync.mockResolvedValue([
        {
          request: {
            identifier: 'notif-1',
            content: {
              data: { type: 'incoming_call', callId: 'call-1' },
            },
          },
        },
        {
          request: {
            identifier: 'notif-2',
            content: {
              data: { type: 'incoming_call', callId: 'call-2' },
            },
          },
        },
        {
          request: {
            identifier: 'notif-3',
            content: {
              data: { type: 'message', conversationId: 'conv-1' },
            },
          },
        },
      ]);

      await dismissNotificationsByCallId('call-1');

      expect(mockDismissNotificationAsync).toHaveBeenCalledTimes(1);
      expect(mockDismissNotificationAsync).toHaveBeenCalledWith('notif-1');
    });
  });
});
