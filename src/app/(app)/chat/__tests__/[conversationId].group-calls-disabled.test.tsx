import { fireEvent, render, waitFor } from '@testing-library/react-native';
import React from 'react';

const mockPush = jest.fn();
const mockBack = jest.fn();
let mockConversationId = 'conv-group';

jest.mock('expo-router', () => {
  const React = require('react');
  return {
    Stack: { Screen: () => null },
    useFocusEffect: (cb: () => (() => void) | void) => {
      React.useEffect(() => cb(), [cb]);
    },
    useLocalSearchParams: () => ({ conversationId: mockConversationId }),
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
  GROUP_CALLS_ENABLED: false,
  CALL_RINGING_TIMEOUT_SECONDS: 45,
}));

import { useConversation } from '@/features/messages/hooks/useConversation';
import {
  startAudioCall,
  startGroupCall,
} from '@/services/call.service';

import '@/lib/supabase';
import ConversationScreen from '../[conversationId]';

const MY_ID = 'user-me';
const OTHER_ID = 'user-other';

function setupGroup() {
  mockConversationId = 'conv-group';
  (useConversation as jest.Mock).mockReturnValue({
    conversation: {
      id: 'conv-group',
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
}

function setupPrivate() {
  mockConversationId = 'conv-private';
  (useConversation as jest.Mock).mockReturnValue({
    conversation: {
      id: 'conv-private',
      type: 'private',
      other_user: {
        id: OTHER_ID,
        display_name: 'Alice',
        username: 'alice',
        avatar_url: null,
      },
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
    senderName: () => 'Alice',
    messagesRef: { current: [] },
  });
}

describe('ConversationScreen — appels de groupe désactivés', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('masque les boutons d appel dans une discussion de groupe', async () => {
    setupGroup();

    const { queryByLabelText } = await render(<ConversationScreen />);

    await waitFor(() => {
      expect(queryByLabelText('Démarrer un appel audio')).toBeNull();
      expect(queryByLabelText('Démarrer un appel vidéo')).toBeNull();
    });
  });
});

describe('ConversationScreen — appels privés', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('affiche les boutons d appel et démarre un appel audio privé', async () => {
    setupPrivate();
    (startAudioCall as jest.Mock).mockResolvedValue({ id: 'call-789' });

    const { getByLabelText } = await render(<ConversationScreen />);

    await waitFor(() =>
      expect(getByLabelText('Démarrer un appel audio')).toBeTruthy()
    );

    fireEvent.press(getByLabelText('Démarrer un appel audio'));

    await waitFor(() => {
      expect(startAudioCall).toHaveBeenCalledWith('conv-private', OTHER_ID);
      expect(startGroupCall).not.toHaveBeenCalled();
      expect(mockPush).toHaveBeenCalledWith({
        pathname: '/call/[callId]',
        params: { callId: 'call-789', conversationId: 'conv-private' },
      });
    });
  });
});
