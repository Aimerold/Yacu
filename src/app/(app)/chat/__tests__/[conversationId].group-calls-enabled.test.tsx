import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import React from 'react';
import { Alert } from 'react-native';

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockedAlert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);

jest.mock('expo-router', () => {
  const React = require('react');
  return {
    Stack: { Screen: () => null },
    useFocusEffect: (cb: () => (() => void) | void) => {
      React.useEffect(() => cb(), [cb]);
    },
    useLocalSearchParams: () => ({ conversationId: 'conv-group' }),
    useNavigation: () => ({
      addListener: jest.fn(() => jest.fn()),
    }),
    useRouter: () => ({ push: mockPush, back: mockBack }),
  };
});

jest.mock('@expo/vector-icons', () => {
  const { Text } = require('react-native');
  return {
    Ionicons: ({ name, testID }: { name: string; testID?: string }) => (
      <Text testID={testID ?? `icon-${name}`}>{name}</Text>
    ),
  };
});

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, left: 0, right: 0, bottom: 0 }),
}));

jest.mock('@/lib/notifications', () => ({
  dismissNotificationsByConversationId: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('@/hooks/useActiveConversation', () => ({
  useActiveConversation: jest.fn(),
}));

jest.mock('@/hooks/useKeyboardVisible', () => ({
  useKeyboardVisible: () => false,
}));

jest.mock('@/hooks/useMyProfile', () => ({
  useMyProfile: () => ({
    id: 'user-me',
    username: 'me',
    display_name: 'Me',
  }),
}));

jest.mock('@/hooks/useUserSettings', () => ({
  useUserSettings: () => ({ settings: null }),
}));

jest.mock('@/features/presence/hooks/useContactPresence', () => ({
  useContactPresence: () => null,
}));

jest.mock('@/features/messages/hooks/useConversation', () => ({
  useConversation: jest.fn(),
}));

jest.mock('@/features/messages/hooks/useConversationLive', () => ({
  useConversationLive: () => ({
    peerTyping: false,
    peerRecording: false,
    peerPresence: null,
    receipts: null,
    notifyTyping: jest.fn(),
    stopTyping: jest.fn(),
    announceRead: jest.fn(),
    notifyRecording: jest.fn(),
  }),
}));

jest.mock('@/features/messages/hooks/useMessageActions', () => ({
  useMessageActions: () => ({
    replyingTo: null,
    editing: null,
    savingEdit: false,
    actionsTarget: null,
    cancelReply: jest.fn(),
    cancelEdit: jest.fn(),
    startEdit: jest.fn(),
    startReply: jest.fn(),
    confirmDelete: jest.fn(),
    setReplyingTo: jest.fn(),
    setActionsTarget: jest.fn(),
    handleSaveEdit: jest.fn(),
  }),
}));

jest.mock('@/features/messages/hooks/useSendMessage', () => ({
  useSendMessage: () => ({
    sendText: jest.fn(),
    sendImage: jest.fn(),
    sendFile: jest.fn(),
    sendAudio: jest.fn(),
    deliver: jest.fn(),
  }),
}));

jest.mock('@/features/messages/hooks/useChatAudioRecorder', () => ({
  useChatAudioRecorder: () => ({
    isRecording: false,
    durationMs: 0,
    startRecording: jest.fn(),
    stopRecording: jest.fn(),
    stopRecordingAndReturn: jest.fn(),
  }),
}));

jest.mock('@/features/messages/hooks/useChatDrafts', () => ({
  useChatDrafts: () => ({
    draftImage: null,
    draftFile: null,
    pickPhoto: jest.fn(),
    pickFile: jest.fn(),
    clearImage: jest.fn(),
    clearFile: jest.fn(),
  }),
}));

jest.mock('@/features/messages/components/ConversationHeader', () => {
  const { View, Text } = require('react-native');
  return function MockConversationHeader({
    rightAction,
    name,
    children,
  }: {
    rightAction?: React.ReactNode;
    name: string;
    children?: React.ReactNode;
  }) {
    return (
      <View testID="conversation-header">
        <Text testID="header-name">{name}</Text>
        {rightAction}
        {children}
      </View>
    );
  };
});

jest.mock('@/features/messages/components/ConversationMessageList', () => {
  const { View } = require('react-native');
  return function MockConversationMessageList() {
    return <View testID="conversation-message-list" />;
  };
});

jest.mock('@/features/messages/components/ChatComposer', () => {
  const { View } = require('react-native');
  return function MockChatComposer() {
    return <View testID="chat-composer" />;
  };
});

jest.mock('@/features/messages/components/ChatPendingAudioBanner', () => {
  const { View } = require('react-native');
  return function MockChatPendingAudioBanner() {
    return <View testID="chat-pending-audio" />;
  };
});

jest.mock('@/features/messages/components/ChatEditBanner', () => {
  const { View } = require('react-native');
  return function MockChatEditBanner() {
    return <View testID="chat-edit-banner" />;
  };
});

jest.mock('@/features/messages/components/ChatReplyBanner', () => {
  const { View } = require('react-native');
  return function MockChatReplyBanner() {
    return <View testID="chat-reply-banner" />;
  };
});

jest.mock('@/features/messages/components/ChatImageDraft', () => {
  const { View } = require('react-native');
  return function MockChatImageDraft() {
    return <View testID="chat-image-draft" />;
  };
});

jest.mock('@/features/messages/components/ChatFileDraft', () => {
  const { View } = require('react-native');
  return function MockChatFileDraft() {
    return <View testID="chat-file-draft" />;
  };
});

jest.mock('@/features/messages/components/ImageViewerModal', () => {
  const { View } = require('react-native');
  return function MockImageViewerModal() {
    return <View testID="image-viewer-modal" />;
  };
});

jest.mock('@/features/messages/components/MessageActionsModal', () => {
  const { View } = require('react-native');
  return function MockMessageActionsModal() {
    return <View testID="message-actions-modal" />;
  };
});

jest.mock('@/features/presence/components/PresenceLabel', () => {
  const { Text } = require('react-native');
  return function MockPresenceLabel() {
    return <Text>presence</Text>;
  };
});

jest.mock('@/services/call.service', () => ({
  startAudioCall: jest.fn(),
  startVideoCall: jest.fn(),
  startGroupCall: jest.fn(),
}));

jest.mock('@/services/group.service', () => ({
  getGroupMembers: jest.fn(),
}));

jest.mock('@/services/offline-messages.service', () => ({
  removePendingTextMessage: jest.fn(),
}));

jest.mock('@/services/pending-audio.service', () => ({
  deletePendingAudio: jest.fn().mockResolvedValue(undefined),
  getPendingAudio: jest.fn().mockResolvedValue(null),
  savePendingAudio: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('@/services/block.service', () => ({
  unblockUser: jest.fn(),
}));

jest.mock('@/lib/supabase', () => ({
  supabase: {
    auth: { getSession: jest.fn().mockResolvedValue({ data: { session: null } }) },
    channel: jest.fn().mockReturnValue({
      on: jest.fn().mockReturnThis(),
      subscribe: jest.fn().mockReturnThis(),
    }),
    removeChannel: jest.fn().mockResolvedValue('ok'),
  },
}));

jest.mock('@/features/calls/config', () => ({
  GROUP_CALLS_ENABLED: true,
  CALL_RINGING_TIMEOUT_SECONDS: 45,
}));

import { useConversation } from '@/features/messages/hooks/useConversation';
import {
  startAudioCall,
  startGroupCall,
  startVideoCall,
} from '@/services/call.service';
import { getGroupMembers } from '@/services/group.service';

import '@/lib/supabase';
import ConversationScreen from '../[conversationId]';

const MY_ID = 'user-me';
const MEMBER_ID = 'user-member';
const CONVERSATION_ID = 'conv-group';

function setupGroup() {
  (useConversation as jest.Mock).mockReturnValue({
    conversation: {
      id: CONVERSATION_ID,
      type: 'group',
      name: 'Mon groupe',
      avatar_url: null,
      other_user: null,
    },
    myId: MY_ID,
    messages: [],
    loading: false,
    loadingMore: false,
    connected: true,
    blockedByMe: false,
    error: '',
    setMessages: jest.fn(),
    setBlockedByMe: jest.fn(),
    markRead: jest.fn(),
    loadOlder: jest.fn(),
    senderName: () => 'Sender',
    messagesRef: { current: [] },
  });

  (getGroupMembers as jest.Mock).mockResolvedValue([
    { user_id: MY_ID, display_name: 'Me', username: 'me' },
    { user_id: MEMBER_ID, display_name: 'Member', username: 'member' },
  ]);
}

describe('ConversationScreen — appels de groupe activés', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedAlert.mockImplementation(() => undefined);
  });

  it('affiche seulement le bouton d appel audio dans un groupe', async () => {
    setupGroup();

    const { getByLabelText, queryByLabelText } = await render(<ConversationScreen />);

    await waitFor(() => {
      expect(getByLabelText('Démarrer un appel audio')).toBeTruthy();
    });
    expect(queryByLabelText('Démarrer un appel vidéo')).toBeNull();
  });

  it('affiche un message si le groupe n a aucun autre membre à appeler', async () => {
    setupGroup();
    (getGroupMembers as jest.Mock).mockResolvedValue([
      { user_id: MY_ID, display_name: 'Me', username: 'me' },
    ]);

    const { getByLabelText, getByText } = await render(<ConversationScreen />);

    await waitFor(() =>
      expect(getByLabelText('Démarrer un appel audio')).toBeTruthy()
    );

    fireEvent.press(getByLabelText('Démarrer un appel audio'));

    await waitFor(() =>
      expect(getByText('Aucun membre à appeler dans ce groupe.')).toBeTruthy()
    );

    expect(startGroupCall).not.toHaveBeenCalled();
    expect(mockedAlert).not.toHaveBeenCalled();
  });

  function pressAlertButton(buttonText: string) {
    mockedAlert.mockImplementation(
      (
        _title: string | null | undefined,
        _message: string | null | undefined,
        buttons
      ) => {
        if (!buttons) return;
        const button = buttons.find(
          (b: { text?: string }) => b.text === buttonText
        );
        if (button?.onPress) {
          button.onPress();
        }
      }
    );
  }

  it('demande confirmation avant de démarrer un appel de groupe', async () => {
    setupGroup();

    const { getByLabelText } = await render(<ConversationScreen />);

    await waitFor(() =>
      expect(getByLabelText('Démarrer un appel audio')).toBeTruthy()
    );

    fireEvent.press(getByLabelText('Démarrer un appel audio'));

    await waitFor(() => {
      expect(mockedAlert).toHaveBeenCalledWith(
        'Appeler le groupe ?',
        'Cela fera sonner 1 membre.',
        expect.arrayContaining([
          expect.objectContaining({ text: 'Annuler', style: 'cancel' }),
          expect.objectContaining({ text: 'Appeler' }),
        ]),
        { cancelable: false }
      );
    });
  });

  it('annule l appel de groupe quand l utilisateur refuse la confirmation', async () => {
    setupGroup();
    pressAlertButton('Annuler');

    const { getByLabelText } = await render(<ConversationScreen />);

    await waitFor(() =>
      expect(getByLabelText('Démarrer un appel audio')).toBeTruthy()
    );

    fireEvent.press(getByLabelText('Démarrer un appel audio'));

    await waitFor(() => {
      expect(startGroupCall).not.toHaveBeenCalled();
    });
  });

  it('utilise le pluriel dans le message de confirmation', async () => {
    setupGroup();
    (getGroupMembers as jest.Mock).mockResolvedValue([
      { user_id: MY_ID, display_name: 'Me', username: 'me' },
      { user_id: MEMBER_ID, display_name: 'Member', username: 'member' },
      { user_id: 'user-3', display_name: 'Bob', username: 'bob' },
    ]);

    const { getByLabelText } = await render(<ConversationScreen />);

    await waitFor(() =>
      expect(getByLabelText('Démarrer un appel audio')).toBeTruthy()
    );

    fireEvent.press(getByLabelText('Démarrer un appel audio'));

    await waitFor(() => {
      expect(mockedAlert).toHaveBeenCalledWith(
        'Appeler le groupe ?',
        'Cela fera sonner 2 membres.',
        expect.anything(),
        expect.anything()
      );
    });
  });

  it('démarre un appel audio de groupe et navigue vers l écran d appel', async () => {
    setupGroup();
    (startGroupCall as jest.Mock).mockResolvedValue({ id: 'call-123' });
    pressAlertButton('Appeler');

    const { getByLabelText } = await render(<ConversationScreen />);

    await waitFor(() =>
      expect(getByLabelText('Démarrer un appel audio')).toBeTruthy()
    );

    await act(async () => {
      fireEvent.press(getByLabelText('Démarrer un appel audio'));
    });

    await waitFor(() => {
      expect(startGroupCall).toHaveBeenCalledWith(
        CONVERSATION_ID,
        'audio',
        [MEMBER_ID]
      );
      expect(mockPush).toHaveBeenCalledWith({
        pathname: '/call/[callId]',
        params: { callId: 'call-123', conversationId: CONVERSATION_ID },
      });
    });

    expect(startAudioCall).not.toHaveBeenCalled();
    expect(startVideoCall).not.toHaveBeenCalled();
  });

  it('traduit call_already_active en message français', async () => {
    setupGroup();
    (startGroupCall as jest.Mock).mockRejectedValue(
      new Error('call_already_active')
    );
    pressAlertButton('Appeler');

    const { getByLabelText, getByText } = await render(<ConversationScreen />);

    await waitFor(() =>
      expect(getByLabelText('Démarrer un appel audio')).toBeTruthy()
    );

    await act(async () => {
      fireEvent.press(getByLabelText('Démarrer un appel audio'));
    });

    await waitFor(() =>
      expect(
        getByText('Un appel est déjà en cours dans cette conversation.')
      ).toBeTruthy()
    );
  });

  it('traduit user_already_in_call en message français', async () => {
    setupGroup();
    (startGroupCall as jest.Mock).mockRejectedValue(
      new Error('user_already_in_call')
    );
    pressAlertButton('Appeler');

    const { getByLabelText, getByText } = await render(<ConversationScreen />);

    await waitFor(() =>
      expect(getByLabelText('Démarrer un appel audio')).toBeTruthy()
    );

    await act(async () => {
      fireEvent.press(getByLabelText('Démarrer un appel audio'));
    });

    await waitFor(() =>
      expect(getByText('Un appel est déjà en cours.')).toBeTruthy()
    );
  });

  it('traduit no_invitees en message français', async () => {
    setupGroup();
    (startGroupCall as jest.Mock).mockRejectedValue(new Error('no_invitees'));
    pressAlertButton('Appeler');

    const { getByLabelText, getByText } = await render(<ConversationScreen />);

    await waitFor(() =>
      expect(getByLabelText('Démarrer un appel audio')).toBeTruthy()
    );

    await act(async () => {
      fireEvent.press(getByLabelText('Démarrer un appel audio'));
    });

    await waitFor(() =>
      expect(getByText('Aucun membre à appeler dans ce groupe.')).toBeTruthy()
    );
  });

  it('traduit invitee_not_member en message français', async () => {
    setupGroup();
    (startGroupCall as jest.Mock).mockRejectedValue(
      new Error('invitee_not_member')
    );
    pressAlertButton('Appeler');

    const { getByLabelText, getByText } = await render(<ConversationScreen />);

    await waitFor(() =>
      expect(getByLabelText('Démarrer un appel audio')).toBeTruthy()
    );

    await act(async () => {
      fireEvent.press(getByLabelText('Démarrer un appel audio'));
    });

    await waitFor(() =>
      expect(
        getByText('Certains invités ne font plus partie du groupe.')
      ).toBeTruthy()
    );
  });

  it('traduit forbidden en message français', async () => {
    setupGroup();
    (startGroupCall as jest.Mock).mockRejectedValue(new Error('forbidden'));
    pressAlertButton('Appeler');

    const { getByLabelText, getByText } = await render(<ConversationScreen />);

    await waitFor(() =>
      expect(getByLabelText('Démarrer un appel audio')).toBeTruthy()
    );

    await act(async () => {
      fireEvent.press(getByLabelText('Démarrer un appel audio'));
    });

    await waitFor(() =>
      expect(getByText("Tu n'as pas le droit de démarrer cet appel.")).toBeTruthy()
    );
  });

  it('affiche un message générique pour une erreur inconnue', async () => {
    setupGroup();
    (startGroupCall as jest.Mock).mockRejectedValue(
      new Error('some_random_error')
    );
    pressAlertButton('Appeler');

    const { getByLabelText, getByText } = await render(<ConversationScreen />);

    await waitFor(() =>
      expect(getByLabelText('Démarrer un appel audio')).toBeTruthy()
    );

    await act(async () => {
      fireEvent.press(getByLabelText('Démarrer un appel audio'));
    });

    await waitFor(() =>
      expect(getByText("Impossible de démarrer l'appel.")).toBeTruthy()
    );
  });
});
