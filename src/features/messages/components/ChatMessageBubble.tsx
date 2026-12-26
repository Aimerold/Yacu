import { Ionicons } from '@expo/vector-icons';
import {
    Platform,
    Pressable,
    StyleSheet,
    Text,
    View,
} from 'react-native';

import { colors } from '@/theme/tokens';

import AudioMessage from '@/features/messages/components/AudioMessage';
import CallLogMessage from '@/features/messages/components/CallLogMessage';
import FileMessage from '@/features/messages/components/FileMessage';
import ImageMessage from '@/features/messages/components/ImageMessage';
import type { ViewerTarget } from '@/features/messages/components/ImageViewerModal';
import MessageTranslation from '@/features/messages/components/MessageTranslation';
import type { TranslationState } from '@/features/messages/utils/translation.utils';
import { isTranslationLanguage } from '@/services/translation.service';
import type { ChatMessage } from '@/features/messages/types/chat-message';
import {
    canActOnMessage,
    deliveryOf,
} from '@/features/messages/utils/chat-message.utils';
import type { PeerReceipts } from '@/services/receipt.service';
import { formatMessageTime } from '@/utils/format';

export type ReplyQuote = {
  senderName: string;
  type: 'text' | 'image' | 'file' | 'audio';
  content: string | null;
  deleted: boolean;
};

type Props = {
  message: ChatMessage;
  myId: string | null;
  receipts: PeerReceipts | null;
  senderName?: string;
  repliedMessage?: ReplyQuote | null;
  onActions: (message: ChatMessage) => void;
  onReply?: (message: ChatMessage) => void;
  onOpenImage: (target: ViewerTarget) => void;
  onRetry: (message: ChatMessage) => void;
  translation?: TranslationState | null;
  targetLanguage?: string | null;
  onTranslate?: () => void;
  onToggleTranslation?: () => void;
  onRetryTranslation?: () => void;
};

export default function ChatMessageBubble({
  message,
  myId,
  receipts,
  senderName,
  repliedMessage,
  onActions,
  onReply,
  onOpenImage,
  onRetry,
  translation,
  targetLanguage,
  onTranslate,
  onToggleTranslation,
  onRetryTranslation,
}: Props) {
  const mine = message.sender_id === myId;
  const isImage = message.type === 'image';
  const isFile = message.type === 'file';
  const isAudio = message.type === 'audio';
  const isCallLog = message.type === 'call_log';
  const deleted = !!message.deleted_at;
  const actionable = canActOnMessage(message, myId);
  const canReply =
    !deleted &&
    message.status !== 'failed' &&
    message.status !== 'pending' &&
    !!onReply;

  const openActions = actionable || canReply
    ? () => onActions(message)
    : undefined;

  const delivery =
    mine && message.status === 'sent' && !deleted
      ? deliveryOf(message, receipts)
      : null;

  function renderQuote() {
    if (!repliedMessage) return null;

    return (
      <View style={styles.quoteRow}>
        <View
          style={[
            styles.quoteBar,
            mine ? styles.quoteBarMine : styles.quoteBarTheirs,
          ]}
        />

        <View style={styles.quoteContent}>
          <Text
            style={[
              styles.quoteName,
              mine ? styles.quoteNameMine : styles.quoteNameTheirs,
            ]}
            numberOfLines={1}
          >
            {repliedMessage.senderName}
          </Text>

          <Text
            style={[
              styles.quoteText,
              mine ? styles.quoteTextMine : styles.quoteTextTheirs,
            ]}
            numberOfLines={2}
          >
            {repliedMessage.deleted
              ? 'Message deleted'
              : repliedMessage.type === 'image'
                ? '📷 Photo'
                : repliedMessage.type === 'file'
                  ? '📎 File'
                  : repliedMessage.type === 'audio'
                    ? '🎙️ Voice message'
                    : repliedMessage.content}
          </Text>
        </View>
      </View>
    );
  }

  if (isCallLog) {
    return (
      <CallLogMessage
        myId={myId}
        content={message.content}
        conversationId={message.conversation_id}
        createdAt={message.created_at}
        mine={mine}
      />
    );
  }

  return (
    <View
      style={[
        styles.row,
        mine ? styles.rowMine : styles.rowTheirs,
      ]}
    >
      <View
        style={[
          styles.line,
          mine ? styles.lineMine : styles.lineTheirs,
        ]}
      >
        {(actionable || canReply) && Platform.OS === 'web' && (
          <Pressable
            onPress={openActions}
            hitSlop={8}
            style={styles.menuButton}
            accessibilityLabel="Message actions"
          >
            <Ionicons
              name="ellipsis-horizontal"
              size={16}
              color="#8493A8"
            />
          </Pressable>
        )}

        <Pressable
          onLongPress={openActions}
          delayLongPress={350}
          style={[
            styles.bubble,
            mine ? styles.bubbleMine : styles.bubbleTheirs,
            isImage && !deleted && styles.bubbleImage,
            isFile && !deleted && styles.bubbleFile,
            isAudio && !deleted && styles.bubbleAudio,
            message.status === 'pending' && styles.bubblePending,
          ]}
        >
          {!mine && !!senderName && (
            <Text
              style={[
                styles.senderName,
                mine ? styles.senderNameMine : styles.senderNameTheirs,
              ]}
              numberOfLines={1}
            >
              {senderName}
            </Text>
          )}

          {renderQuote()}

          {deleted ? (
            <View style={styles.tombstone}>
              <Ionicons
                name="ban-outline"
                size={14}
                color={mine ? '#5A3511' : '#8493A8'}
              />

              <Text
                style={[
                  styles.tombstoneText,
                  mine
                    ? styles.tombstoneMine
                    : styles.tombstoneTheirs,
                ]}
              >
                Message deleted
              </Text>
            </View>
          ) : isFile ? (
            <FileMessage
              fileName={message.file_name}
              fileSize={message.file_size}
              mediaPath={message.media_path}
              onLongPress={openActions}
            />
          ) : isImage ? (
            <ImageMessage
              mediaPath={message.media_path}
              localUri={message.localUri}
              onLongPress={openActions}
              onOpen={() =>
                onOpenImage({
                  mediaPath: message.media_path,
                  localUri: message.localUri,
                  canDownload: message.status === 'sent',
                })
              }
            />
          ) : isAudio ? (
            <AudioMessage
              mediaPath={message.media_path}
              localUri={message.localUri}
              durationMs={message.audio_duration_ms ?? 0}
              waveform={message.audio_waveform}
              mine={mine}
              onLongPress={openActions}
            />
          ) : (
            <Text
              style={mine ? styles.textMine : styles.textTheirs}
            >
              {message.content}
            </Text>
          )}

          <View
            style={[
              styles.metaRow,
              (isImage || isFile || isAudio) && !deleted && styles.metaAttached,
            ]}
          >
            <Text
              style={
                mine
                  ? styles.metaMineText
                  : styles.metaTheirsText
              }
            >
              {message.edited_at && !deleted && !isFile ? 'edited · ' : ''}
              {formatMessageTime(message.created_at)}
              {mine && message.status === 'pending'
                ? ' · Sending…'
                : ''}
            </Text>

            {delivery && (
              <Ionicons
                name={
                  delivery === 'sent'
                    ? 'checkmark'
                    : 'checkmark-done'
                }
                size={14}
                color={delivery === 'read' ? '#FFFFFF' : '#5A3511'}
              />
            )}
          </View>

          {!deleted && message.type === 'text' && translation && targetLanguage && isTranslationLanguage(targetLanguage) && (
            <MessageTranslation
              state={translation}
              mine={mine}
              targetLanguage={targetLanguage}
              onTranslate={onTranslate ?? (() => undefined)}
              onToggleVisibility={onToggleTranslation ?? (() => undefined)}
              onRetry={onRetryTranslation ?? (() => undefined)}
            />
          )}
        </Pressable>
      </View>

      {mine && message.status === 'failed' && (
        <Pressable
          onPress={() => onRetry(message)}
          hitSlop={8}
        >
          <Text style={styles.failed}>
            Failed to send · Try again
          </Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    marginBottom: 8,
    maxWidth: '100%',
  },
  rowMine: {
    alignItems: 'flex-end',
  },
  rowTheirs: {
    alignItems: 'flex-start',
  },
  line: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    maxWidth: '100%',
  },
  lineMine: {
    justifyContent: 'flex-end',
  },
  lineTheirs: {
    justifyContent: 'flex-start',
  },
  menuButton: {
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  bubble: {
    maxWidth: '80%',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  bubbleImage: {
    padding: 4,
  },
  bubbleFile: {
    padding: 6,
  },
  bubbleAudio: {
    padding: 10,
  },
  bubbleMine: {
    backgroundColor: '#FF8A32',
    borderBottomRightRadius: 4,
  },
  bubbleTheirs: {
    backgroundColor: '#10223A',
    borderBottomLeftRadius: 4,
  },
  bubblePending: {
    opacity: 0.65,
  },
  textMine: {
    color: '#081426',
    fontSize: 15,
  },
  textTheirs: {
    color: '#FFFFFF',
    fontSize: 15,
  },
  tombstone: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  tombstoneText: {
    fontSize: 14,
    fontStyle: 'italic',
  },
  tombstoneMine: {
    color: '#5A3511',
  },
  tombstoneTheirs: {
    color: '#8493A8',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-end',
    gap: 4,
    marginTop: 4,
  },
  metaMineText: {
    color: '#5A3511',
    fontSize: 11,
  },
  metaTheirsText: {
    color: '#8493A8',
    fontSize: 11,
  },
  metaAttached: {
    paddingHorizontal: 6,
    paddingBottom: 2,
  },
  failed: {
    color: '#FF8A32',
    fontSize: 12,
    marginTop: 4,
  },

  senderName: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 4,
  },

  senderNameMine: {
    color: '#5A3511',
  },

  senderNameTheirs: {
    color: colors.accent,
  },

  quoteRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    marginBottom: 6,
    borderRadius: 8,
    overflow: 'hidden',
  },

  quoteBar: {
    width: 3,
    borderTopLeftRadius: 8,
    borderBottomLeftRadius: 8,
  },

  quoteBarMine: {
    backgroundColor: '#5A3511',
  },

  quoteBarTheirs: {
    backgroundColor: colors.accent,
  },

  quoteContent: {
    flex: 1,
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: 'rgba(0,0,0,0.15)',
  },

  quoteName: {
    fontSize: 12,
    fontWeight: '700',
  },

  quoteNameMine: {
    color: '#5A3511',
  },

  quoteNameTheirs: {
    color: colors.accent,
  },

  quoteText: {
    fontSize: 12,
    marginTop: 1,
  },

  quoteTextMine: {
    color: '#5A3511',
  },

  quoteTextTheirs: {
    color: '#A8B6C8',
  },
});