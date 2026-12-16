import { fireEvent, render } from '@testing-library/react-native';
import React from 'react';

import ConversationMessageList from '@/features/messages/components/ConversationMessageList';
import type { ChatMessage } from '@/features/messages/types/chat-message';

jest.mock('@/features/messages/components/ChatMessageBubble', () => {
  const { View } = require('react-native');
  return function MockChatMessageBubble({
    message,
    onReply,
    onActions,
    testID,
  }: {
    message: ChatMessage;
    onReply?: (message: ChatMessage) => void;
    onActions?: (message: ChatMessage) => void;
    testID?: string;
  }) {
    return (
      <View testID={testID ?? `bubble-${message.id}`}>
        {onReply && (
          <View
            testID={`reply-trigger-${message.id}`}
            onTouchEnd={() => onReply(message)}
          />
        )}
        {onActions && (
          <View
            testID={`actions-trigger-${message.id}`}
            onTouchEnd={() => onActions(message)}
          />
        )}
      </View>
    );
  };
});

const MY_ID = 'user-me';
const OTHER_ID = 'user-other';
const CONVERSATION_ID = 'conv-1';

function makeMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'msg-1',
    conversation_id: CONVERSATION_ID,
    sender_id: OTHER_ID,
    type: 'text',
    content: 'Hello private',
    media_path: null,
    file_name: null,
    file_size: null,
    audio_duration_ms: null,
    audio_waveform: null,
    reply_to_id: null,
    call_id: null,
    created_at: new Date().toISOString(),
    edited_at: null,
    deleted_at: null,
    status: 'sent',
    ...overrides,
  };
}

describe('ConversationMessageList — réponse en privé', () => {
  it('transmet onReply à la bulle même quand isGroup est false', async () => {
    const message = makeMessage();
    const onReply = jest.fn();
    const messagesRef = { current: [message] };

    const { getByTestId } = await render(
      <ConversationMessageList
        messages={[message]}
        myId={MY_ID}
        isGroup={false}
        receipts={null}
        senderName={() => 'Other User'}
        messagesRef={messagesRef}
        loadingMore={false}
        onLoadOlder={jest.fn()}
        onRetry={jest.fn()}
        onActions={jest.fn()}
        onReply={onReply}
        onOpenImage={jest.fn()}
      />
    );

    fireEvent(getByTestId(`reply-trigger-${message.id}`), 'onTouchEnd');

    expect(onReply).toHaveBeenCalledTimes(1);
    expect(onReply).toHaveBeenCalledWith(message);
  });

  it('ne transmet pas onReply à la bulle si le callback est absent', async () => {
    const message = makeMessage();
    const messagesRef = { current: [message] };

    const { queryByTestId } = await render(
      <ConversationMessageList
        messages={[message]}
        myId={MY_ID}
        isGroup={false}
        receipts={null}
        senderName={() => 'Other User'}
        messagesRef={messagesRef}
        loadingMore={false}
        onLoadOlder={jest.fn()}
        onRetry={jest.fn()}
        onActions={jest.fn()}
        onOpenImage={jest.fn()}
      />
    );

    expect(
      queryByTestId(`reply-trigger-${message.id}`)
    ).toBeNull();
  });
});
