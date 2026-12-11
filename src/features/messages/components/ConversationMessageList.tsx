import type { ReplyQuote } from '@/features/messages/components/ChatMessageBubble';
import ChatMessageBubble from '@/features/messages/components/ChatMessageBubble';
import type { ChatMessage } from '@/features/messages/types/chat-message';
import type { PeerReceipts } from '@/services/receipt.service';
import type { ViewerTarget } from '@/features/messages/components/ImageViewerModal';
import React from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  StyleSheet,
} from 'react-native';

export type ConversationMessageListProps = {
  messages: ChatMessage[];
  myId: string | null;
  isGroup: boolean;
  receipts: PeerReceipts | null;
  senderName: (senderId: string) => string | null;
  messagesRef: React.MutableRefObject<ChatMessage[]>;
  loadingMore: boolean;
  onLoadOlder: () => Promise<void>;
  onRetry: (message: ChatMessage) => void;
  onActions: (message: ChatMessage) => void;
  onReply?: (message: ChatMessage) => void;
  onOpenImage: (target: ViewerTarget) => void;
};

export default function ConversationMessageList({
  messages,
  myId,
  isGroup,
  receipts,
  senderName,
  messagesRef,
  loadingMore,
  onLoadOlder,
  onRetry,
  onActions,
  onReply,
  onOpenImage,
}: ConversationMessageListProps) {
  const renderMessage = React.useCallback(
    ({ item }: { item: ChatMessage }) => {
      const isGroupMessage = isGroup && !item.deleted_at;
      const name = isGroupMessage
        ? senderName(item.sender_id)
        : null;

      let repliedMessage: ReplyQuote | null = null;

      if (item.reply_to_id) {
        const original = messagesRef.current.find(
          (message) => message.id === item.reply_to_id
        );

        if (original) {
          repliedMessage = {
            senderName:
              senderName(original.sender_id) ??
              (original.sender_id === myId
                ? 'Toi'
                : 'Inconnu'),
            type:
              original.type === 'image'
                ? 'image'
                : original.type === 'file'
                  ? 'file'
                  : original.type === 'audio'
                    ? 'audio'
                    : 'text',
            content: original.content,
            deleted: !!original.deleted_at,
          };
        }
      }

      return (
        <ChatMessageBubble
          message={item}
          myId={myId}
          receipts={receipts}
          senderName={name ?? undefined}
          repliedMessage={repliedMessage}
          onActions={onActions}
          onReply={isGroup ? onReply : undefined}
          onOpenImage={onOpenImage}
          onRetry={onRetry}
        />
      );
    },
    [
      isGroup,
      myId,
      receipts,
      senderName,
      messagesRef,
      onActions,
      onReply,
      onOpenImage,
      onRetry,
    ]
  );

  return (
    <FlatList
      style={styles.flex}
      data={messages}
      extraData={receipts}
      inverted
      keyExtractor={(item) => item.id}
      renderItem={renderMessage}
      contentContainerStyle={styles.list}
      onEndReached={onLoadOlder}
      onEndReachedThreshold={0.3}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode={
        Platform.OS === 'ios'
          ? 'interactive'
          : 'on-drag'
      }
      ListFooterComponent={
        loadingMore ? (
          <ActivityIndicator
            color="#FF8A32"
            style={styles.moreLoader}
          />
        ) : undefined
      }
    />
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  list: {
    paddingHorizontal: 12,
    paddingTop: 8,
  },
  moreLoader: {
    marginVertical: 16,
  },
});
