import { act, renderHook, waitFor } from '@testing-library/react-native';

const mockRegisterAndSavePushToken = jest.fn().mockResolvedValue(undefined);
const mockReplacePushToken = jest.fn().mockResolvedValue(undefined);
const mockUnregisterStoredPushToken = jest.fn().mockResolvedValue(undefined);
const mockInitializeNotifications = jest.fn().mockResolvedValue(undefined);
const mockGetLastNotificationResponse = jest.fn().mockResolvedValue(null);
const mockClearLastNotificationResponse = jest.fn().mockResolvedValue(undefined);
const mockAddNotificationResponseListener = jest.fn().mockResolvedValue(() => undefined);
const mockDismissNotificationsByConversationId = jest.fn().mockResolvedValue(undefined);
const mockEnsureFullScreenIntentPermission = jest.fn().mockResolvedValue(undefined);
const mockDismissFullScreenIncomingCall = jest.fn();
const mockRegisterBackgroundIncomingCallTask = jest.fn().mockResolvedValue(undefined);
const mockUnregisterBackgroundIncomingCallTask = jest.fn().mockResolvedValue(undefined);

jest.mock('@/lib/notifications', () => ({
  initializeNotifications: () => mockInitializeNotifications(),
  registerAndSavePushToken: () => mockRegisterAndSavePushToken(),
  replacePushToken: (token: string) => mockReplacePushToken(token),
  unregisterStoredPushToken: () => mockUnregisterStoredPushToken(),
  getLastNotificationResponse: () => mockGetLastNotificationResponse(),
  clearLastNotificationResponse: () => mockClearLastNotificationResponse(),
  addNotificationResponseListener: (handler: unknown) =>
    mockAddNotificationResponseListener(handler),
  dismissNotificationsByConversationId: (id: string) =>
    mockDismissNotificationsByConversationId(id),
}));

jest.mock('@/lib/full-screen-call', () => ({
  ensureFullScreenIntentPermission: () => mockEnsureFullScreenIntentPermission(),
  dismissFullScreenIncomingCall: () => mockDismissFullScreenIncomingCall(),
}));

jest.mock('@/lib/background-call', () => ({
  registerBackgroundIncomingCallTask: () => mockRegisterBackgroundIncomingCallTask(),
  unregisterBackgroundIncomingCallTask: () => mockUnregisterBackgroundIncomingCallTask(),
}));

jest.mock('@/lib/active-conversation', () => ({
  getActiveConversationId: () => 'active-conversation',
}));

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));

const mockSettings = { push_notifications_enabled: true };

jest.mock('@/hooks/useUserSettings', () => ({
  useUserSettings: () => ({ settings: mockSettings }),
}));

let mockCurrentSession: { user: { id: string } } | null = null;
const mockAuthListeners: ((
  event: string,
  session: typeof mockCurrentSession
) => void)[] = [];

jest.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: jest.fn().mockImplementation(() =>
        Promise.resolve({ data: { session: mockCurrentSession }, error: null })
      ),
      onAuthStateChange: jest.fn().mockImplementation((handler: any) => {
        mockAuthListeners.push(handler);
        return {
          data: { subscription: { unsubscribe: jest.fn() } },
        };
      }),
    },
  },
}));

jest.mock('expo-notifications', () => ({
  addPushTokenListener: jest.fn().mockReturnValue({ remove: jest.fn() }),
  addNotificationReceivedListener: jest.fn().mockReturnValue({ remove: jest.fn() }),
  registerTaskAsync: jest.fn().mockResolvedValue(undefined),
  unregisterTaskAsync: jest.fn().mockResolvedValue(undefined),
}));

const mockAppStateAddEventListener = jest.fn().mockReturnValue({
  remove: jest.fn(),
});

jest.mock('react-native', () => ({
  Platform: { OS: 'ios', select: jest.fn() },
  AppState: {
    addEventListener: (...args: unknown[]) => mockAppStateAddEventListener(...args),
  },
}));

import { usePushNotifications } from '@/features/notifications/hooks/usePushNotifications';
import * as Notifications from 'expo-notifications';

async function flushPromises() {
  await new Promise<void>((resolve) => setImmediate(resolve));
}

function emitAuthStateChange(session: typeof mockCurrentSession) {
  mockCurrentSession = session;
  mockAuthListeners.forEach((handler) => handler('SIGNED_IN', session));
}

describe('usePushNotifications', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSettings.push_notifications_enabled = true;
    mockCurrentSession = { user: { id: 'user-1' } };
    mockAuthListeners.length = 0;
    mockGetLastNotificationResponse.mockResolvedValue(null);

    Object.defineProperty(require('react-native'), 'Platform', {
      value: { OS: 'ios', select: jest.fn() },
      writable: true,
      configurable: true,
    });
  });

  it('initialise les notifications au montage', async () => {
    await renderHook(() => usePushNotifications());

    await waitFor(() => {
      expect(mockInitializeNotifications).toHaveBeenCalled();
    });
  });

  it('enregistre le token lorsque les notifications sont activees', async () => {
    await renderHook(() => usePushNotifications());

    await flushPromises();

    await waitFor(() => {
      expect(mockRegisterAndSavePushToken).toHaveBeenCalledTimes(1);
    });
  });

  it('ne demande pas le token si les notifications sont desactivees', async () => {
    mockSettings.push_notifications_enabled = false;

    await renderHook(() => usePushNotifications());

    await flushPromises();

    expect(mockRegisterAndSavePushToken).not.toHaveBeenCalled();
  });

  it('supprime le token distant lors de la desactivation des notifications', async () => {
    mockSettings.push_notifications_enabled = true;

    const { rerender } = await renderHook(() => usePushNotifications());

    await flushPromises();
    expect(mockRegisterAndSavePushToken).toHaveBeenCalledTimes(1);

    mockSettings.push_notifications_enabled = false;
    await act(async () => {
      rerender({});
    });

    await flushPromises();

    await waitFor(() => {
      expect(mockUnregisterStoredPushToken).toHaveBeenCalledTimes(1);
    });
  });

  it('remplace le token lorsque le token Expo change', async () => {
    const addPushTokenListener = Notifications.addPushTokenListener as jest.Mock;
    let tokenHandler: ((token: { data: string }) => void) | null = null;

    addPushTokenListener.mockImplementation((handler) => {
      tokenHandler = handler;
      return { remove: jest.fn() };
    });

    await renderHook(() => usePushNotifications());

    await flushPromises();

    expect(tokenHandler).not.toBeNull();

    await act(async () => {
      tokenHandler?.({ data: 'new-token' });
    });

    await waitFor(() => {
      expect(mockReplacePushToken).toHaveBeenCalledWith('new-token');
    });
  });

  it('ne remplace pas le token s il n y a pas de session active', async () => {
    mockCurrentSession = null;

    const addPushTokenListener = Notifications.addPushTokenListener as jest.Mock;
    let tokenHandler: ((token: { data: string }) => void) | null = null;

    addPushTokenListener.mockImplementation((handler) => {
      tokenHandler = handler;
      return { remove: jest.fn() };
    });

    await renderHook(() => usePushNotifications());

    await flushPromises();

    await act(async () => {
      tokenHandler?.({ data: 'orphan-token' });
    });

    await flushPromises();

    expect(mockReplacePushToken).not.toHaveBeenCalled();
  });

  it('nettoie les notifications de la conversation active au retour au premier plan', async () => {
    let appStateHandler: ((state: string) => void) | null = null;

    mockAppStateAddEventListener.mockImplementation((event, handler) => {
      expect(event).toBe('change');
      appStateHandler = handler;
      return { remove: jest.fn() };
    });

    await renderHook(() => usePushNotifications());

    expect(mockAppStateAddEventListener).toHaveBeenCalled();

    await act(async () => {
      appStateHandler?.('active');
    });

    await flushPromises();

    expect(mockDismissNotificationsByConversationId).toHaveBeenCalledWith(
      'active-conversation'
    );
  });

  it('route une notification de message vers le chat', async () => {
    let responseHandler: ((data: unknown) => void) | null = null;

    mockAddNotificationResponseListener.mockImplementation((handler) => {
      responseHandler = handler;
      return () => undefined;
    });

    await renderHook(() => usePushNotifications());

    await flushPromises();

    await act(async () => {
      responseHandler?.({
        type: 'message',
        conversationId: 'conv-1',
      });
    });

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith({
        pathname: '/(app)/chat/[conversationId]',
        params: { conversationId: 'conv-1' },
      });
    });
  });

  it('enregistre le background task au montage', async () => {
    await renderHook(() => usePushNotifications());

    await waitFor(() => {
      expect(mockRegisterBackgroundIncomingCallTask).toHaveBeenCalledTimes(1);
    });
  });

  it('route une notification d appel entrant vers l ecran d appel', async () => {
    let responseHandler: ((data: unknown) => void) | null = null;

    mockAddNotificationResponseListener.mockImplementation((handler) => {
      responseHandler = handler;
      return () => undefined;
    });

    await renderHook(() => usePushNotifications());

    await flushPromises();

    await act(async () => {
      responseHandler?.({
        type: 'incoming_call',
        callId: 'call-1',
        conversationId: 'conv-1',
      });
    });

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith({
        pathname: '/(app)/call/[callId]',
        params: { callId: 'call-1', conversationId: 'conv-1' },
      });
    });
    expect(mockDismissFullScreenIncomingCall).toHaveBeenCalled();
  });

  it('ignore les notifications avec des donnees invalides', async () => {
    let responseHandler: ((data: unknown) => void) | null = null;

    mockAddNotificationResponseListener.mockImplementation((handler) => {
      responseHandler = handler;
      return () => undefined;
    });

    await renderHook(() => usePushNotifications());

    await flushPromises();

    await act(async () => {
      responseHandler?.({ type: 'message' });
      responseHandler?.({ type: 'incoming_call', callId: 123 });
      responseHandler?.({});
      responseHandler?.(null);
    });

    await flushPromises();

    expect(mockPush).not.toHaveBeenCalled();
  });

  it('traite la derniere notification au demarrage', async () => {
    mockGetLastNotificationResponse.mockResolvedValue({
      type: 'message',
      conversationId: 'conv-startup',
    });

    await renderHook(() => usePushNotifications());

    await flushPromises();

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith({
        pathname: '/(app)/chat/[conversationId]',
        params: { conversationId: 'conv-startup' },
      });
    });

    expect(mockClearLastNotificationResponse).toHaveBeenCalledTimes(1);
  });

  it('route un appel entrant au demarrage a froid', async () => {
    mockGetLastNotificationResponse.mockResolvedValue({
      type: 'incoming_call',
      callId: 'call-startup',
      conversationId: 'conv-startup',
    });

    await renderHook(() => usePushNotifications());

    await flushPromises();

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith({
        pathname: '/(app)/call/[callId]',
        params: { callId: 'call-startup', conversationId: 'conv-startup' },
      });
    });

    expect(mockClearLastNotificationResponse).toHaveBeenCalledTimes(1);
  });

  it('ne traite qu une seule fois la derniere notification au demarrage', async () => {
    mockGetLastNotificationResponse.mockResolvedValue({
      type: 'message',
      conversationId: 'conv-startup',
    });

    const { rerender } = await renderHook(() => usePushNotifications());

    await flushPromises();

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledTimes(1);
    });

    expect(mockClearLastNotificationResponse).toHaveBeenCalledTimes(1);

    mockPush.mockClear();

    await act(async () => {
      rerender({});
    });

    await flushPromises();

    expect(mockPush).not.toHaveBeenCalled();
    expect(mockClearLastNotificationResponse).toHaveBeenCalledTimes(1);
  });

  it('ne declenche qu un seul enregistrement de token a la fois', async () => {
    mockRegisterAndSavePushToken.mockImplementation(
      () => new Promise((resolve) => setTimeout(resolve, 50))
    );

    await renderHook(() => usePushNotifications());

    await act(async () => {
      emitAuthStateChange({ user: { id: 'user-1' } });
    });

    await flushPromises();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(mockRegisterAndSavePushToken).toHaveBeenCalledTimes(1);
  });

  it('reagit aux changements d authentification', async () => {
    mockCurrentSession = null;

    await renderHook(() => usePushNotifications());

    await flushPromises();

    expect(mockRegisterAndSavePushToken).not.toHaveBeenCalled();

    await act(async () => {
      emitAuthStateChange({ user: { id: 'user-2' } });
    });

    await waitFor(() => {
      expect(mockRegisterAndSavePushToken).toHaveBeenCalledTimes(1);
    });
  });

  it('supprime le listener au demontage', async () => {
    const remove = jest.fn();
    mockAddNotificationResponseListener.mockReturnValue(remove);

    const { unmount } = await renderHook(() => usePushNotifications());

    await waitFor(() => {
      expect(mockAddNotificationResponseListener).toHaveBeenCalled();
    });

    await act(async () => {
      unmount();
    });

    expect(remove).toHaveBeenCalled();
  });

  it('ne route pas automatiquement vers CallScreen un appel entrant recu au premier plan (Android)', async () => {
    Object.defineProperty(require('react-native'), 'Platform', {
      value: { OS: 'android', select: jest.fn() },
      writable: true,
      configurable: true,
    });

    const addNotificationReceivedListener =
      require('expo-notifications').addNotificationReceivedListener as jest.Mock;
    let notificationHandler: ((event: {
      request: { content: { data: Record<string, unknown> } };
    }) => void) | null = null;

    addNotificationReceivedListener.mockImplementation((handler) => {
      notificationHandler = handler;
      return { remove: jest.fn() };
    });

    await renderHook(() => usePushNotifications());
    await flushPromises();

    expect(notificationHandler).not.toBeNull();

    await act(async () => {
      notificationHandler?.({
        request: {
          content: {
            data: {
              type: 'incoming_call',
              callId: 'call-foreground',
              conversationId: 'conv-foreground',
            },
          },
        },
      });
    });

    await flushPromises();

    // Au premier plan, IncomingCallModal (Realtime) gère l'affichage.
    expect(mockPush).not.toHaveBeenCalled();

    // Remettre le mock iOS par défaut pour les tests suivants.
    Object.defineProperty(require('react-native'), 'Platform', {
      value: { OS: 'ios', select: jest.fn() },
      writable: true,
      configurable: true,
    });
  });

  it('ignore les notifications non-appel recues au premier plan', async () => {
    Object.defineProperty(require('react-native'), 'Platform', {
      value: { OS: 'android', select: jest.fn() },
      writable: true,
      configurable: true,
    });

    const addNotificationReceivedListener =
      require('expo-notifications').addNotificationReceivedListener as jest.Mock;
    let notificationHandler: ((event: {
      request: { content: { data: Record<string, unknown> } };
    }) => void) | null = null;

    addNotificationReceivedListener.mockImplementation((handler) => {
      notificationHandler = handler;
      return { remove: jest.fn() };
    });

    await renderHook(() => usePushNotifications());
    await flushPromises();

    await act(async () => {
      notificationHandler?.({
        request: {
          content: {
            data: {
              type: 'message',
              conversationId: 'conv-foreground',
            },
          },
        },
      });
    });

    await flushPromises();

    expect(mockPush).not.toHaveBeenCalled();

    Object.defineProperty(require('react-native'), 'Platform', {
      value: { OS: 'ios', select: jest.fn() },
      writable: true,
      configurable: true,
    });
  });
});
