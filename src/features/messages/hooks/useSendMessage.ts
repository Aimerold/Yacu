import { useCallback } from 'react';

import type { ChatMessage } from '@/features/messages/types/chat-message';
import {
  isPermissionError,
  upsertMessages,
} from '@/features/messages/utils/chat-message.utils';
import type { PreparedAudio } from '@/services/audio.service';
import {
  audioToArrayBuffer,
  buildChatAudioPath,
  uploadChatAudio,
} from '@/services/audio.service';
import type { PreparedFile } from '@/services/file.service';
import {
  buildChatFilePath,
  fileToArrayBuffer,
  uploadChatFile,
} from '@/services/file.service';
import type { PreparedImage } from '@/services/media.service';
import {
  buildChatImagePath,
  uploadChatImage,
} from '@/services/media.service';
import type { Message } from '@/services/message.service';
import {
  MESSAGE_MAX_LENGTH,
  sendAudioMessage,
  sendFileMessage,
  sendImageMessage,
  sendTextMessage,
} from '@/services/message.service';
import {
  addPendingTextMessage,
  removePendingTextMessage,
} from '@/services/offline-messages.service';
import { generateId } from '@/utils/id';

export type SendMessageActions = {
  replyingTo: ChatMessage | null;
  cancelReply: () => void;
};

export type SendMessageOptions = {
  conversationId: string | undefined;
  myId: string | null;
  setMessages: React.Dispatch<
    React.SetStateAction<ChatMessage[]>
  >;
  setNotice: (notice: string) => void;
  stopTyping: () => void;
  actions: SendMessageActions;
  pendingImages: React.MutableRefObject<Map<string, PreparedImage>>;
  pendingFiles: React.MutableRefObject<Map<string, PreparedFile>>;
  pendingAudios: React.MutableRefObject<Map<string, PreparedAudio>>;
};

export function useSendMessage({
  conversationId,
  myId,
  setMessages,
  setNotice,
  stopTyping,
  actions,
  pendingImages,
  pendingFiles,
  pendingAudios,
}: SendMessageOptions) {
  const deliver = useCallback(
    async (message: ChatMessage, replyToId?: string) => {
      if (!conversationId) return;

      try {
        let saved: Message;

        if (message.type === 'image') {
          const image = pendingImages.current.get(message.id);

          if (!image || !message.media_path) {
            throw new Error('Photo indisponible.');
          }

          await uploadChatImage(
            message.media_path,
            image.base64
          );

          saved = await sendImageMessage({
            id: message.id,
            conversationId,
            mediaPath: message.media_path,
            replyToId,
          });

          pendingImages.current.delete(message.id);
        } else if (message.type === 'file') {
          const file = pendingFiles.current.get(message.id);

          if (
            !file ||
            !message.media_path ||
            !message.file_name ||
            !message.file_size
          ) {
            throw new Error('Fichier indisponible.');
          }

          const buffer = await fileToArrayBuffer(file.uri);

          await uploadChatFile(
            message.media_path,
            buffer,
            file.mimeType
          );

          saved = await sendFileMessage({
            id: message.id,
            conversationId,
            mediaPath: message.media_path,
            fileName: message.file_name,
            fileSize: message.file_size,
            replyToId,
          });

          pendingFiles.current.delete(message.id);
        } else if (message.type === 'audio') {
          const audio = pendingAudios.current.get(message.id);

          if (
            !audio ||
            !message.media_path ||
            !message.audio_duration_ms
          ) {
            throw new Error('Message vocal indisponible.');
          }

          const buffer = await audioToArrayBuffer(audio.uri);

          await uploadChatAudio(
            message.media_path,
            buffer,
            audio.mimeType
          );

          saved = await sendAudioMessage({
            id: message.id,
            conversationId,
            mediaPath: message.media_path,
            audioDurationMs: message.audio_duration_ms,
            audioWaveform: message.audio_waveform ?? undefined,
            replyToId,
          });

          pendingAudios.current.delete(message.id);
        } else {
          if (!message.content) return;

          saved = await sendTextMessage({
            id: message.id,
            conversationId,
            content: message.content,
            replyToId,
          });

          await removePendingTextMessage(message.id);
        }

        setMessages((previous) =>
          upsertMessages(previous, [
            {
              ...saved,
              status: 'sent',
              localUri: message.localUri,
            },
          ])
        );
      } catch (e) {
        if (isPermissionError(e)) {
          pendingImages.current.delete(message.id);
          pendingFiles.current.delete(message.id);
          pendingAudios.current.delete(message.id);
          await removePendingTextMessage(message.id);

          setMessages((previous) =>
            previous.filter((item) => item.id !== message.id)
          );

          setNotice(
            'Tu ne peux pas envoyer de message dans cette conversation.'
          );

          return;
        }

        if (message.type === 'audio') {
          setNotice(
            "Impossible d'envoyer le message vocal. Vérifie ta connexion ou réessaie."
          );
        }

        setMessages((previous) =>
          upsertMessages(previous, [
            { ...message, status: 'failed' },
          ])
        );
      }
    },
    [
      conversationId,
      pendingImages,
      pendingFiles,
      pendingAudios,
      setMessages,
      setNotice,
    ]
  );

  const sendText = useCallback(
    async (
      content: string,
      inputHelpers: {
        setInput: (value: string) => void;
        setInputHeight: (height: number) => void;
        minInputHeight: number;
      }
    ) => {
      const replyToId = actions.replyingTo?.id;

      if (!content || !conversationId || !myId) return;
      if (content.length > MESSAGE_MAX_LENGTH) return;

      const optimistic: ChatMessage = {
        id: generateId(),
        conversation_id: conversationId,
        sender_id: myId,
        type: 'text',
        content,
        media_path: null,
        file_name: null,
        file_size: null,
        audio_duration_ms: null,
        audio_waveform: null,
        reply_to_id: replyToId ?? null,
        call_id: null,
        created_at: new Date().toISOString(),
        edited_at: null,
        deleted_at: null,
        status: 'pending',
      };

      stopTyping();
      setNotice('');
      actions.cancelReply();
      setMessages((previous) =>
        upsertMessages(previous, [optimistic])
      );
      inputHelpers.setInput('');
      inputHelpers.setInputHeight(inputHelpers.minInputHeight);

      await addPendingTextMessage({
        id: optimistic.id,
        conversationId,
        content,
        replyToId: replyToId ?? null,
        createdAt: optimistic.created_at,
      });

      void deliver(optimistic, replyToId);
    },
    [
      actions,
      conversationId,
      deliver,
      myId,
      setMessages,
      setNotice,
      stopTyping,
    ]
  );

  const sendImage = useCallback(
    (draft: PreparedImage | null, clearDraft: () => void) => {
      if (!draft || !conversationId || !myId) return;

      const id = generateId();
      const replyToId = actions.replyingTo?.id;

      const optimistic: ChatMessage = {
        id,
        conversation_id: conversationId,
        sender_id: myId,
        type: 'image',
        content: null,
        media_path: buildChatImagePath(conversationId, myId, id),
        file_name: null,
        file_size: null,
        audio_duration_ms: null,
        audio_waveform: null,
        reply_to_id: replyToId ?? null,
        call_id: null,
        created_at: new Date().toISOString(),
        edited_at: null,
        deleted_at: null,
        status: 'pending',
        localUri: draft.uri,
      };

      pendingImages.current.set(id, draft);

      stopTyping();
      setNotice('');
      actions.cancelReply();
      setMessages((previous) =>
        upsertMessages(previous, [optimistic])
      );
      clearDraft();

      void deliver(optimistic, replyToId);
    },
    [
      actions,
      conversationId,
      deliver,
      myId,
      pendingImages,
      setMessages,
      setNotice,
      stopTyping,
    ]
  );

  const sendFile = useCallback(
    (draft: PreparedFile | null, clearDraft: () => void) => {
      if (!draft || !conversationId || !myId) return;

      const id = generateId();
      const replyToId = actions.replyingTo?.id;

      const optimistic: ChatMessage = {
        id,
        conversation_id: conversationId,
        sender_id: myId,
        type: 'file',
        content: null,
        media_path: buildChatFilePath(
          conversationId,
          myId,
          id,
          draft.extension
        ),
        file_name: draft.name,
        file_size: draft.size,
        audio_duration_ms: null,
        audio_waveform: null,
        reply_to_id: replyToId ?? null,
        call_id: null,
        created_at: new Date().toISOString(),
        edited_at: null,
        deleted_at: null,
        status: 'pending',
      };

      pendingFiles.current.set(id, draft);

      stopTyping();
      setNotice('');
      actions.cancelReply();
      setMessages((previous) =>
        upsertMessages(previous, [optimistic])
      );
      clearDraft();

      void deliver(optimistic, replyToId);
    },
    [
      actions,
      conversationId,
      deliver,
      myId,
      pendingFiles,
      setMessages,
      setNotice,
      stopTyping,
    ]
  );

  const sendAudio = useCallback(
    (prepared: PreparedAudio, waveform: number[]) => {
      if (!conversationId || !myId) return;

      const durationMs = Math.round(prepared.durationMs);

      if (durationMs < 500) {
        setNotice('Message vocal trop court.');
        return;
      }

      const id = generateId();
      const replyToId = actions.replyingTo?.id;

      const optimistic: ChatMessage = {
        id,
        conversation_id: conversationId,
        sender_id: myId,
        type: 'audio',
        content: null,
        media_path: buildChatAudioPath(
          conversationId,
          myId,
          id,
          prepared.extension
        ),
        file_name: null,
        file_size: null,
        audio_duration_ms: durationMs,
        audio_waveform: waveform,
        reply_to_id: replyToId ?? null,
        call_id: null,
        created_at: new Date().toISOString(),
        edited_at: null,
        deleted_at: null,
        status: 'pending',
        localUri: prepared.uri,
      };

      pendingAudios.current.set(id, prepared);

      stopTyping();
      setNotice('');
      actions.cancelReply();
      setMessages((previous) =>
        upsertMessages(previous, [optimistic])
      );

      void deliver(optimistic, replyToId);
    },
    [
      actions,
      conversationId,
      deliver,
      myId,
      pendingAudios,
      setMessages,
      setNotice,
      stopTyping,
    ]
  );

  return {
    deliver,
    sendText,
    sendImage,
    sendFile,
    sendAudio,
  };
}
