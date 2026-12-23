import { act, render, waitFor } from '@testing-library/react-native';
import React from 'react';

const mockPush = jest.fn();
const mockBack = jest.fn();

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

const mockStopRecordingAndReturn = jest.fn().mockResolvedValue(null);
let mockIsRecording = false;

jest.mock('@/features/messages/hooks/useChatAudioRecorder', () => ({
  useChatAudioRecorder: () => ({
    get isRecording() {
      return mockIsRecording;
    },
    durationMs: 0,
    startRecording: jest.fn(),
    stopRecording: jest.fn(),
    stopRecordingAndReturn: () => mockStopRecordingAndReturn(),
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
  const { View, Text } = require('react-native');
  return function MockChatComposer({
    onToggleRecording,
    isRecording,
  }: {
    onToggleRecording?: () => void;
    isRecording?: boolean;
  }) {
    return (
      <View testID="chat-composer">
        <Text
          testID="toggle-recording"
          onPress={onToggleRecording}
        >{`recording:${isRecording}`}</Text>
      </View>
    );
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

let mockChannelHandlers: Record<
  string,
  ((payload: { new: Record<string, unknown> }) => void) | undefined
> = {};
let mockChannels: string[] = [];

jest.mock('@/lib/supabase', () => ({
  supabase: {
    auth: { getSession: jest.fn().mockResolvedValue({ data: { session: null } }) },
    channel: jest.fn((name: string) => {
      mockChannels.push(name);
      return {
        on: jest.fn(
          (
            _event: string,
            _filter: unknown,
            handler: (payload: { new: Record<string, unknown> }) => void
          ) => {
            mockChannelHandlers[name] = handler;
            return { on: jest.fn(), subscribe: jest.fn() };
          }
        ),
        subscribe: jest.fn(),
      };
    }),
    removeChannel: jest.fn().mockResolvedValue('ok'),
  },
}));

jest.mock('@/features/calls/config', () => ({
  GROUP_CALLS_ENABLED: true,
  CALL_RINGING_TIMEOUT_SECONDS: 45,
}));

import { useConversation } from '@/features/messages/hooks/useConversation';
import { getGroupMembers } from '@/services/group.service';

import ConversationScreen from '../[conversationId]';

const MY_ID = 'user-me';
const MEMBER_ID = 'user-member';
const CONVERSATION_ID = 'conv-group';

function setupGroup() {
  mockIsRecording = false;
  mockStopRecordingAndReturn.mockResolvedValue(null);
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

describe('ConversationScreen — enregistrement et invitations de groupe', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockChannelHandlers = {};
    mockChannels = [];
  });

  it('crée un canal distinct pour les invitations de groupe', async () => {
    setupGroup();

    await render(<ConversationScreen />);

    await waitFor(() => {
      expect(mockChannels).toContain(`incoming-group-calls-recording:${MY_ID}`);
    });
    expect(mockChannels).toContain(`incoming-calls-recording:${MY_ID}`);
  });

  it('sauvegarde l\'enregistrement en cours quand une invitation de groupe arrive', async () => {
    setupGroup();
    mockIsRecording = true;

    await render(<ConversationScreen />);

    await waitFor(() => {
      expect(mockChannels).toContain(`incoming-group-calls-recording:${MY_ID}`);
    });

    const handler = mockChannelHandlers[`incoming-group-calls-recording:${MY_ID}`];
    expect(handler).toBeDefined();

    await act(async () => {
      handler?.({ new: { user_id: MY_ID, status: 'invited' } });
    });

    await waitFor(() => {
      expect(mockStopRecordingAndReturn).toHaveBeenCalled();
    });
  });

  it('ne sauvegarde rien si aucun enregistrement n\'est en cours', async () => {
    setupGroup();
    mockIsRecording = false;

    await render(<ConversationScreen />);

    await waitFor(() => {
      expect(mockChannels).toContain(`incoming-group-calls-recording:${MY_ID}`);
    });

    const handler = mockChannelHandlers[`incoming-group-calls-recording:${MY_ID}`];
    expect(handler).toBeDefined();

    await act(async () => {
      handler?.({ new: { user_id: MY_ID, status: 'invited' } });
    });

    expect(mockStopRecordingAndReturn).not.toHaveBeenCalled();
  });
});
