import { useState, useCallback, useRef, useEffect } from 'react';
import type { ChatMessage } from '@/features/messages/types/chat-message';
import {
  canEditMessage,
  editErrorMessage,
  upsertMessages,
} from '@/features/messages/utils/chat-message.utils';
import { deleteMessage, editMessage } from '@/services/message.service';
import { removeChatAudio } from '@/services/audio.service';
import { removeChatFile } from '@/services/file.service';
import { removeChatImage } from '@/services/media.service';

export type UseMessageActionsOptions = {
  myId: string | null;
  setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  setNotice: (message: string) => void;
  onEditFinished?: () => void;
  onDeleteFailed?: (message: ChatMessage) => void;
};

export type UseMessageActionsResult = {
  editing: ChatMessage | null;
  replyingTo: ChatMessage | null;
  actionsTarget: ChatMessage | null;
  savingEdit: boolean;
  startEdit: () => void;
  cancelEdit: () => void;
  startReply: () => void;
  cancelReply: () => void;
  setReplyingTo: React.Dispatch<React.SetStateAction<ChatMessage | null>>;
  setActionsTarget: React.Dispatch<React.SetStateAction<ChatMessage | null>>;
  handleSaveEdit: (input: string, onEditFinished?: () => void) => Promise<void>;
  handleDelete: (message: ChatMessage) => Promise<void>;
  confirmDelete: () => void;
};

/**
 * Hook dédié aux actions sur les messages : modification, suppression et réponse.
 */
export function useMessageActions({
  myId,
  setMessages,
  setNotice,
  onEditFinished,
  onDeleteFailed,
}: UseMessageActionsOptions): UseMessageActionsResult {
  const onEditFinishedRef = useRef(onEditFinished);
  const onDeleteFailedRef = useRef(onDeleteFailed);

  useEffect(() => {
    onEditFinishedRef.current = onEditFinished;
    onDeleteFailedRef.current = onDeleteFailed;
  }, [onEditFinished, onDeleteFailed]);

  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [actionsTarget, setActionsTarget] =
    useState<ChatMessage | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const startEdit = useCallback(() => {
    const target = actionsTarget;

    setActionsTarget(null);

    if (!target || !canEditMessage(target, myId)) {
      return;
    }

    setNotice('');
    setReplyingTo(null);
    setEditing(target);
  }, [actionsTarget, myId, setNotice]);

  const cancelEdit = useCallback(() => {
    setEditing(null);
  }, []);

  const startReply = useCallback(() => {
    const target = actionsTarget;

    setActionsTarget(null);

    if (!target) return;
    if (target.deleted_at || target.status === 'failed') {
      return;
    }

    setNotice('');
    setEditing(null);
    setReplyingTo(target);
  }, [actionsTarget, setNotice]);

  const cancelReply = useCallback(() => {
    setReplyingTo(null);
  }, []);

  const handleSaveEdit = useCallback(
    async (input: string, onSaved?: () => void) => {
      if (!editing || savingEdit) return;

      const content = input.trim();

      if (!content) return;

      if (content === (editing.content ?? '')) {
        cancelEdit();
        onEditFinishedRef.current?.();
        return;
      }

      setSavingEdit(true);
      setNotice('');

      try {
        const saved = await editMessage({
          id: editing.id,
          content,
        });

        setMessages((previous) =>
          upsertMessages(previous, [
            { ...saved, status: 'sent' },
          ])
        );

        cancelEdit();
        onEditFinishedRef.current?.();
      } catch (e) {
        setNotice(editErrorMessage(e));
      } finally {
        setSavingEdit(false);
      }
    },
    [editing, savingEdit, cancelEdit, setMessages, setNotice]
  );

  const handleDelete = useCallback(
    async (message: ChatMessage) => {
      setNotice('');

      if (message.status === 'failed') {
        onDeleteFailedRef.current?.(message);
        return;
      }

      try {
        const saved = await deleteMessage(message.id);

        setMessages((previous) =>
          upsertMessages(previous, [
            { ...saved, status: 'sent' },
          ])
        );

        if (editing?.id === message.id) cancelEdit();

        if (
          message.type === 'image' &&
          message.media_path
        ) {
          void removeChatImage(
            message.media_path
          ).catch(() => undefined);
        }

        if (
          message.type === 'file' &&
          message.media_path
        ) {
          void removeChatFile(
            message.media_path
          ).catch(() => undefined);
        }

        if (
          message.type === 'audio' &&
          message.media_path
        ) {
          void removeChatAudio(
            message.media_path
          ).catch(() => undefined);
        }
      } catch {
        setNotice(
          'Impossible de supprimer le message. Réessaie.'
        );
      }
    },
    [cancelEdit, editing, setMessages, setNotice]
  );

  const confirmDelete = useCallback(() => {
    const target = actionsTarget;

    setActionsTarget(null);

    if (target) void handleDelete(target);
  }, [actionsTarget, handleDelete]);

  return {
    editing,
    replyingTo,
    actionsTarget,
    savingEdit,
    startEdit,
    cancelEdit,
    startReply,
    cancelReply,
    setReplyingTo,
    setActionsTarget,
    handleSaveEdit,
    handleDelete,
    confirmDelete,
  };
}
