let mockPlatformOS = 'ios';

const mockRpc = jest.fn();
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
    rpc: (...args: unknown[]) => mockRpc(...args),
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
const mockClearLastNotificationResponseAsync = jest.fn();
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
  clearLastNotificationResponseAsync: () => mockClearLastNotificationResponseAsync(),
  getPresentedNotificationsAsync: () => mockGetPresentedNotificationsAsync(),
  dismissNotificationAsync: (identifier: string) =>
    mockDismissNotificationAsync(identifier),
  addNotificationResponseReceivedListener: (handler: unknown) =>
    mockAddNotificationResponseReceivedListener(handler),
  AndroidImportance: {
    HIGH: 'high',
    MAX: 'max',
  },
  AndroidNotificationVisibility: {
    PUBLIC: 'public',
  },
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

const mockGetActiveConversationId = jest.fn().mockReturnValue(null);

jest.mock('@/lib/active-conversation', () => ({
  getActiveConversationId: () => mockGetActiveConversationId(),
}));


import {
  clearLastNotificationResponse,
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
    beforeEach(() => {
      mockRpc.mockResolvedValue({ error: null });
    });

    it('enregistre le token via la RPC register_push_token', async () => {
      await savePushToken('', 'token-1');

      expect(mockRpc).toHaveBeenCalledWith('register_push_token', {
        p_token: 'token-1',
        p_platform: 'ios',
      });
    });

    it('utilise la platform android sur Android', async () => {
      mockPlatformOS = 'android';

      await savePushToken('', 'token-1');

      expect(mockRpc).toHaveBeenCalledWith('register_push_token', {
        p_token: 'token-1',
        p_platform: 'android',
      });

      mockPlatformOS = 'ios';
    });

    it('echoue si aucune session active', async () => {
      mockGetSession.mockResolvedValue({
        data: { session: null },
        error: null,
      });

      await expect(savePushToken('', 'token-1')).rejects.toThrow(
        'Session invalide'
      );
      expect(mockRpc).not.toHaveBeenCalled();
    });

    it('ne fait rien si le token est vide', async () => {
      await savePushToken('', '');
      expect(mockRpc).not.toHaveBeenCalled();
    });

    it('propage une erreur RPC', async () => {
      mockRpc.mockResolvedValue({
        error: { code: '42501', message: 'not authorized' },
      });

      await expect(savePushToken('', 'token-1')).rejects.toThrow(
        'not authorized'
      );
    });
  });

  describe('registerAndSavePushToken', () => {
    beforeEach(() => {
      mockRpc.mockResolvedValue({ error: null });
    });

    it('enregistre un nouveau token apres permission accordee', async () => {
      mockGetPermissionsAsync.mockResolvedValue({ status: 'granted' });
      mockGetExpoPushTokenAsync.mockResolvedValue({ data: 'new-token' });
      mockGetItem.mockResolvedValue(null);

      await registerAndSavePushToken();

      expect(mockGetExpoPushTokenAsync).toHaveBeenCalled();
      expect(mockRpc).toHaveBeenCalledWith('register_push_token', {
        p_token: 'new-token',
        p_platform: 'ios',
      });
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
    });
  });

  describe('replacePushToken', () => {
    beforeEach(() => {
      mockRpc.mockResolvedValue({ error: null });
    });

    it('supprime l ancien token et enregistre le nouveau', async () => {
      mockGetItem.mockResolvedValue('old-token');
      mockDelete.mockResolvedValue({ error: null });

      await replacePushToken('new-token');

      expect(mockDelete).toHaveBeenCalledWith('token', 'old-token');
      expect(mockRpc).toHaveBeenCalledWith('register_push_token', {
        p_token: 'new-token',
        p_platform: 'ios',
      });
      expect(mockSetItem).toHaveBeenCalledWith(
        'yacu.expo_push_token',
        'new-token'
      );
    });

    it('n essaie pas de supprimer si le token est identique', async () => {
      mockGetItem.mockResolvedValue('same-token');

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
    function getHandler() {
      expect(mockSetNotificationHandler).toHaveBeenCalledTimes(1);
      const handler = mockSetNotificationHandler.mock.calls[0][0] as {
        handleNotification: (notification: {
          request: { content: { data: Record<string, unknown> } };
        }) => Promise<{
          shouldShowBanner: boolean;
          shouldShowList: boolean;
          shouldPlaySound: boolean;
          shouldSetBadge: boolean;
        }>;
      };
      return handler;
    }

    function buildNotification(data: Record<string, unknown>) {
      return {
        request: {
          content: { data },
        },
      };
    }

    it('configure le handler et les canaux Android', async () => {
      mockPlatformOS = 'android';

      await initializeNotifications();

      expect(mockSetNotificationHandler).toHaveBeenCalled();
      expect(mockSetNotificationChannelAsync).toHaveBeenCalledWith(
        'messages_v2',
        expect.any(Object)
      );
      expect(mockSetNotificationChannelAsync).toHaveBeenCalledWith(
        'calls',
        expect.any(Object)
      );

      const calls = mockSetNotificationChannelAsync.mock.calls;
      const messagesCall = calls.find((call) => call[0] === 'messages_v2');
      const callsChannelCall = calls.find((call) => call[0] === 'calls');

      expect(messagesCall?.[1]).toEqual(
        expect.objectContaining({
          importance: 'high',
        })
      );
      expect(messagesCall?.[1]).not.toHaveProperty('sound');

      expect(callsChannelCall?.[1]).toEqual(
        expect.objectContaining({
          importance: 'max',
          sound: 'ringtone',
        })
      );

      mockPlatformOS = 'ios';
    });

    it('supprime au premier plan les notifications d appel entrant', async () => {
      mockPlatformOS = 'ios';
      await initializeNotifications();

      const result = await getHandler().handleNotification(
        buildNotification({ type: 'incoming_call', callId: 'call-1' })
      );

      expect(result).toEqual({
        shouldShowBanner: false,
        shouldShowList: false,
        shouldPlaySound: false,
        shouldSetBadge: true,
      });
    });

    it('affiche les messages sauf si la conversation est deja ouverte', async () => {
      mockPlatformOS = 'ios';
      mockGetActiveConversationId.mockReturnValue('conv-1');

      await initializeNotifications();

      const visibleResult = await getHandler().handleNotification(
        buildNotification({ type: 'message', conversationId: 'conv-2' })
      );
      expect(visibleResult).toEqual({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: true,
      });

      const hiddenResult = await getHandler().handleNotification(
        buildNotification({ type: 'message', conversationId: 'conv-1' })
      );
      expect(hiddenResult).toEqual({
        shouldShowBanner: false,
        shouldShowList: false,
        shouldPlaySound: true,
        shouldSetBadge: true,
      });

      mockGetActiveConversationId.mockReturnValue(null);
    });

    it('affiche les notifications de type inconnu', async () => {
      mockPlatformOS = 'ios';
      await initializeNotifications();

      const result = await getHandler().handleNotification(
        buildNotification({ type: 'unknown_event' })
      );

      expect(result).toEqual({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: true,
      });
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

  describe('clearLastNotificationResponse', () => {
    it('appelle clearLastNotificationResponseAsync', async () => {
      mockClearLastNotificationResponseAsync.mockResolvedValue(undefined);

      await clearLastNotificationResponse();

      expect(mockClearLastNotificationResponseAsync).toHaveBeenCalledTimes(1);
    });

    it('n echec pas silencieusement si l API leve', async () => {
      mockClearLastNotificationResponseAsync.mockRejectedValue(
        new Error('not available')
      );

      await expect(clearLastNotificationResponse()).resolves.toBeUndefined();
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
