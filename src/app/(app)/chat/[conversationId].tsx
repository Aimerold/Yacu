import type { ReplyQuote } from '@/features/messages/components/ChatMessageBubble';
import ChatMessageBubble from '@/features/messages/components/ChatMessageBubble';
import ChatReplyBanner from '@/features/messages/components/ChatReplyBanner';
import type { ChatMessage } from '@/features/messages/types/chat-message';
import type { ConversationSummary } from '@/services/conversation.service';
import {
  getConversationById,
  getCurrentUserId,
} from '@/services/conversation.service';
import { getGroupMembers } from '@/services/group.service';
import type { Message } from '@/services/message.service';
import {
  MESSAGE_MAX_LENGTH,
  MESSAGE_PAGE_SIZE,
  deleteMessage,
  editMessage,
  getMessages,
  markConversationRead,
  sendAudioMessage,
  sendFileMessage,
  sendImageMessage,
  sendTextMessage,
  subscribeToConversationMessages,
} from '@/services/message.service';
import { Ionicons } from '@expo/vector-icons';
import { useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import ChatComposer from '@/features/messages/components/ChatComposer';
import ChatEditBanner from '@/features/messages/components/ChatEditBanner';
import ChatFileDraft from '@/features/messages/components/ChatFileDraft';
import ChatImageDraft from '@/features/messages/components/ChatImageDraft';
import type { PreparedAudio } from '@/services/audio.service';
import {
  AudioError,
  audioToArrayBuffer,
  buildChatAudioPath,
  createWaveformCollector,
  getRecordingOptions,
  removeChatAudio,
  requestAudioPermission,
  startRecording,
  stopRecording,
  uploadChatAudio,
} from '@/services/audio.service';
import type { PreparedFile } from '@/services/file.service';
import {
  FileError,
  buildChatFilePath,
  fileToArrayBuffer,
  pickChatFile,
  removeChatFile,
  uploadChatFile,
} from '@/services/file.service';
import type { PreparedImage } from '@/services/media.service';
import {
  MediaError,
  buildChatImagePath,
  pickImageFromLibrary,
  removeChatImage,
  takePhoto,
  uploadChatImage,
} from '@/services/media.service';

import {
  addPendingTextMessage,
  getPendingTextMessagesForConversation,
  removePendingTextMessage,
} from '@/services/offline-messages.service';

import {
  canEditMessage,
  editErrorMessage,
  isPermissionError,
  upsertMessages,
} from '@/features/messages/utils/chat-message.utils';

import { isUserBlocked, unblockUser } from '@/services/block.service';

import { startAudioCall } from '@/services/call.service';

import ConversationHeader from '@/features/messages/components/ConversationHeader';
import type { ViewerTarget } from '@/features/messages/components/ImageViewerModal';
import ImageViewerModal from '@/features/messages/components/ImageViewerModal';
import MessageActionsModal from '@/features/messages/components/MessageActionsModal';
import { useConversationLive } from '@/features/messages/hooks/useConversationLive';
import PresenceLabel from '@/features/presence/components/PresenceLabel';
import { useContactPresence } from '@/features/presence/hooks/useContactPresence';
import { useActiveConversation } from '@/hooks/useActiveConversation';
import { useKeyboardVisible } from '@/hooks/useKeyboardVisible';
import { useUserSettings } from '@/hooks/useUserSettings';
import { generateId } from '@/utils/id';

const KEYBOARD_BEHAVIOR: 'padding' | undefined = 'padding';

const MIN_INPUT_HEIGHT = 44;

export default function ConversationScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const keyboardVisible = useKeyboardVisible();
  const { conversationId } = useLocalSearchParams<{
    conversationId: string;
  }>();

  useActiveConversation(conversationId);

  const [conversation, setConversation] =
    useState<ConversationSummary | null>(null);
  const [myId, setMyId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [inputHeight, setInputHeight] = useState(
    MIN_INPUT_HEIGHT
  );
  const [draftImage, setDraftImage] =
    useState<PreparedImage | null>(null);
  const [draftFile, setDraftFile] =
    useState<PreparedFile | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(
    null
  );
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(
    null
  );
  const [savingEdit, setSavingEdit] = useState(false);
  const [startingCall, setStartingCall] = useState(false);
  const [actionsTarget, setActionsTarget] =
    useState<ChatMessage | null>(null);
  const [viewer, setViewer] = useState<ViewerTarget | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [connected, setConnected] = useState(true);
  const [blockedByMe, setBlockedByMe] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const { settings } = useUserSettings();
  const typingEnabled =
    settings?.typing_indicator_enabled ?? true;

  const {
    peerTyping,
    peerRecording,
    peerPresence,
    receipts,
    notifyTyping,
    stopTyping,
    announceRead,
    notifyRecording,
  } = useConversationLive({
    conversationId,
    typingEnabled,
  });

  const isGroup = conversation?.type === 'group';

  const serverPresence = useContactPresence(
    isGroup ? undefined : conversation?.other_user?.id
  );

  // Présence temps réel reçue par Realtime dans la conversation active,
  // avec fallback sur le polling serveur.
  const presence = peerPresence ?? serverPresence;

  const messagesRef = useRef<ChatMessage[]>([]);
  const [memberNames, setMemberNames] = useState<
    Map<string, string>
  >(new Map());

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const senderName = useCallback(
    (senderId: string) => {
      return memberNames.get(senderId) ?? null;
    },
    [memberNames]
  );

  const pendingImages = useRef(
    new Map<string, PreparedImage>()
  );
  const pendingFiles = useRef(
    new Map<string, PreparedFile>()
  );
  const pendingAudios = useRef(
    new Map<string, PreparedAudio>()
  );

  // NOUVEAU : Collecteur de waveform
  const waveformCollector = useRef(createWaveformCollector());

  const bottomPadding = keyboardVisible
    ? 8
    : Math.max(insets.bottom, 8) + 8;

  const audioRecorderOptions = useMemo(
    () => getRecordingOptions(),
    []
  );
  const audioRecorder = useAudioRecorder(audioRecorderOptions);
  const audioRecorderState = useAudioRecorderState(audioRecorder);

  // Sécurité : si l'écran se ferme pendant l'enregistrement, informer l'interlocuteur.
  useEffect(() => {
    return () => {
      if (audioRecorderState.isRecording) {
        notifyRecording(false);
      }
    };
  }, [audioRecorderState.isRecording, notifyRecording]);

  const markRead = useCallback(() => {
    if (!conversationId) return;

    markConversationRead(conversationId)
      .then(() => announceRead())
      .catch((e) => {
        console.warn('[Yacu Chat] markConversationRead failed:', e);
      });
  }, [conversationId, announceRead]);

  const syncLatest = useCallback(async () => {
    if (!conversationId) return;

    try {
      const latest = await getMessages(conversationId);

      setMessages((previous) =>
        upsertMessages(
          previous,
          latest.map((message) => ({
            ...message,
            status: 'sent' as const,
          }))
        )
      );

      markRead();
    } catch {
      // Réseau coupé : nouvelle synchronisation à la reconnexion.
    }
  }, [conversationId, markRead]);

  const deliver = useCallback(
    async (message: ChatMessage, replyToId?: string) => {
      if (!conversationId) return;

      try {
        let saved: Message;

        if (message.type === 'image') {
          const image = pendingImages.current.get(
            message.id
          );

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
          const file = pendingFiles.current.get(
            message.id
          );

          if (
            !file ||
            !message.media_path ||
            !message.file_name ||
            !message.file_size
          ) {
            throw new Error('Fichier indisponible.');
          }

          const buffer = await fileToArrayBuffer(
            file.uri
          );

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
          const audio = pendingAudios.current.get(
            message.id
          );

          console.log('[chat] deliver audio - audio:', {
            hasAudio: !!audio,
            mediaPath: message.media_path,
            durationMs: message.audio_duration_ms,
            mimeType: audio?.mimeType,
          });

          if (
            !audio ||
            !message.media_path ||
            !message.audio_duration_ms
          ) {
            throw new Error('Message vocal indisponible.');
          }

          const buffer = await audioToArrayBuffer(
            audio.uri
          );

          console.log('[chat] deliver audio - buffer byteLength:', buffer.byteLength);

          await uploadChatAudio(
            message.media_path,
            buffer,
            audio.mimeType
          );

          console.log('[chat] avant sendAudioMessage - message:', {
            id: message.id,
            mediaPath: message.media_path,
            durationMs: message.audio_duration_ms,
            hasWaveform: !!message.audio_waveform,
          });

          saved = await sendAudioMessage({
            id: message.id,
            conversationId,
            mediaPath: message.media_path,
            audioDurationMs: message.audio_duration_ms,
            audioWaveform: message.audio_waveform ?? undefined,
            replyToId,
          });

          console.log('[chat] après sendAudioMessage - saved:', saved.id);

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
            previous.filter(
              (item) => item.id !== message.id
            )
          );

          setNotice(
            'Tu ne peux pas envoyer de message dans cette conversation.'
          );

          return;
        }

        // Erreur technique (stockage, réseau, fichier vide…) : on signale
        // précisément le problème pour un vocal, sans l'afficher comme un
        // refus de permission.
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
    [conversationId]
  );

  const flushPendingMessages = useCallback(async () => {
    if (!conversationId) return;

    const pending =
      await getPendingTextMessagesForConversation(
        conversationId
      );

      for (const item of pending) {
        const message: ChatMessage = {
          id: item.id,
          conversation_id: item.conversationId,
          sender_id: myId ?? '',
          type: 'text',
          content: item.content,
          media_path: null,
          file_name: null,
          file_size: null,
          audio_duration_ms: null,
          audio_waveform: null,
          reply_to_id: item.replyToId ?? null,
          call_id: null,
          created_at: item.createdAt,
          edited_at: null,
          deleted_at: null,
          status: 'pending',
        };

        await deliver(message, item.replyToId ?? undefined);
      }
  }, [conversationId, myId, deliver]);

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        if (!conversationId) {
          throw new Error('Conversation manquante.');
        }

        const [
          conversationResult,
          userId,
          firstPage,
        ] = await Promise.all([
          getConversationById(conversationId),
          getCurrentUserId(),
          getMessages(conversationId),
        ]);

        let members: { user_id: string; display_name: string | null; username: string }[] = [];

        if (conversationResult?.type === 'group') {
          members = await getGroupMembers(conversationId);
        }

        const names = new Map(
          members.map((member) => [
            member.user_id,
            member.display_name || member.username,
          ])
        );

        if (!active) return;

        setMemberNames(names);

        if (!conversationResult) {
          setError(
            'Conversation introuvable ou accès refusé.'
          );
          return;
        }

        const otherId =
          conversationResult.other_user?.id;

        const blocked = otherId
          ? await isUserBlocked(otherId).catch(
              () => false
            )
          : false;

        if (!active) return;

        setConversation(conversationResult);
        setMyId(userId);
        setBlockedByMe(blocked);

        setMessages(
          firstPage.map((message) => ({
            ...message,
            status: 'sent' as const,
          }))
        );

        setHasMore(
          firstPage.length === MESSAGE_PAGE_SIZE
        );

        markRead();
      } catch {
        if (active) {
          setError(
            'Impossible de charger cette conversation.'
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();

    return () => {
      active = false;
    };
  }, [conversationId, markRead]);

  useEffect(() => {
    if (!conversationId) return;

    const unsubscribe =
      subscribeToConversationMessages(conversationId, {
        onInsert: (message) => {
          setMessages((previous) =>
            upsertMessages(previous, [
              { ...message, status: 'sent' },
            ])
          );

          markRead();
        },
        onUpdate: (message) => {
          setMessages((previous) =>
            upsertMessages(previous, [
              { ...message, status: 'sent' },
            ])
          );
        },
        onStatus: (status) => {
          const isConnected = status === 'SUBSCRIBED';
          setConnected(isConnected);

          if (isConnected) {
            void syncLatest();
            void flushPendingMessages();
          }
        },
      });

    return unsubscribe;
  }, [
    conversationId,
    markRead,
    syncLatest,
    flushPendingMessages,
  ]);

  useEffect(() => {
    const subscription = AppState.addEventListener(
      'change',
      (state) => {
        if (state === 'active') {
          markRead();
          void syncLatest();
          void flushPendingMessages();
        }
      }
    );

    return () => subscription.remove();
  }, [markRead, syncLatest, flushPendingMessages]);


  useEffect(() => {
  if (messages.length > 0) {
    markRead();
  }
  }, [messages.length, markRead]);

  async function loadOlder() {
    if (!conversationId || loadingMore || !hasMore) {
      return;
    }

    const oldestSent = [...messagesRef.current]
      .reverse()
      .find((message) => message.status === 'sent');

    if (!oldestSent) return;

    setLoadingMore(true);

    try {
      const page = await getMessages(
        conversationId,
        oldestSent.created_at
      );

      setMessages((previous) =>
        upsertMessages(
          previous,
          page.map((message) => ({
            ...message,
            status: 'sent' as const,
          }))
        )
      );

      setHasMore(page.length === MESSAGE_PAGE_SIZE);
    } catch {
      // On pourra réessayer en remontant dans la liste.
    } finally {
      setLoadingMore(false);
    }
  }

  function handleChangeText(value: string) {
    setInput(value);

    if (editing) return;

    if (value.trim().length > 0) {
      notifyTyping();
    } else {
      stopTyping();
    }
  }

  async function handleSend() {
    const content = input.trim();
    const replyToId = replyingTo?.id;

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
    setReplyingTo(null);
    setMessages((previous) =>
      upsertMessages(previous, [optimistic])
    );
    setInput('');
    setInputHeight(MIN_INPUT_HEIGHT);

    await addPendingTextMessage({
      id: optimistic.id,
      conversationId,
      content,
      replyToId: replyToId ?? null,
      createdAt: optimistic.created_at,
    });

    void deliver(optimistic, replyToId);
  }

  async function handlePickPhoto(
    source: 'library' | 'camera'
  ) {
    setNotice('');

    try {
      const image =
        source === 'camera'
          ? await takePhoto()
          : await pickImageFromLibrary();

      if (image) {
        setDraftFile(null);
        setDraftImage(image);
      }
    } catch (e) {
      setNotice(
        e instanceof MediaError
          ? e.message
          : "Impossible d'ajouter la photo."
      );
    }
  }

  async function handlePickFile() {
    setNotice('');

    try {
      const file = await pickChatFile();

      if (file) {
        setDraftImage(null);
        setDraftFile(file);
      }
    } catch (e) {
      setNotice(
        e instanceof FileError
          ? e.message
          : "Impossible d'ajouter le fichier."
      );
    }
  }

  function handleSendPhoto() {
    if (!draftImage || !conversationId || !myId) return;

    const id = generateId();
    const replyToId = replyingTo?.id;

    const optimistic: ChatMessage = {
      id,
      conversation_id: conversationId,
      sender_id: myId,
      type: 'image',
      content: null,
      media_path: buildChatImagePath(
        conversationId,
        myId,
        id
      ),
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
      localUri: draftImage.uri,
    };

    pendingImages.current.set(id, draftImage);

    stopTyping();
    setNotice('');
    setReplyingTo(null);
    setMessages((previous) =>
      upsertMessages(previous, [optimistic])
    );
    setDraftImage(null);

    void deliver(optimistic, replyToId);
  }

  function handleSendFile() {
    if (!draftFile || !conversationId || !myId) return;

    const id = generateId();
    const replyToId = replyingTo?.id;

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
        draftFile.extension
      ),
      file_name: draftFile.name,
      file_size: draftFile.size,
      audio_duration_ms: null,
      audio_waveform: null,
      reply_to_id: replyToId ?? null,
      call_id: null,
      created_at: new Date().toISOString(),
      edited_at: null,
      deleted_at: null,
      status: 'pending',
    };

    pendingFiles.current.set(id, draftFile);

    stopTyping();
    setNotice('');
    setReplyingTo(null);
    setMessages((previous) =>
      upsertMessages(previous, [optimistic])
    );
    setDraftFile(null);

    void deliver(optimistic, replyToId);
  }

  // ✅ MODIFIÉ : Accepte la waveform
  function handleSendAudio(prepared: PreparedAudio, waveform: number[]) {
    if (!conversationId || !myId) return;

    console.log('[chat] handleSendAudio - prepared:', {
      uri: prepared.uri,
      durationMs: prepared.durationMs,
      size: prepared.size,
      mimeType: prepared.mimeType,
      extension: prepared.extension,
      waveformLength: waveform.length,
    });

    // ✅ Utiliser prepared.durationMs (calculé par stopRecording)
    const durationMs = Math.round(prepared.durationMs);

    if (durationMs < 500) {
      setNotice('Message vocal trop court.');
      return;
    }

    const id = generateId();
    const replyToId = replyingTo?.id;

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
    setReplyingTo(null);
    setMessages((previous) =>
      upsertMessages(previous, [optimistic])
    );

    void deliver(optimistic, replyToId);
  }

  // ✅ MODIFIÉ : Démarre et arrête le collecteur
  async function handleToggleRecording() {
    if (audioRecorderState.isRecording) {
      try {
        notifyRecording(false);
        const prepared = await stopRecording(audioRecorder);
        // ✅ Récupérer les niveaux AVANT d'envoyer
        const waveform = waveformCollector.current.stop();
        handleSendAudio(prepared, waveform);
      } catch (e) {
        notifyRecording(false);
        setNotice(
          e instanceof AudioError
            ? e.message
            : "Impossible d'envoyer le message vocal."
        );
      }
      return;
    }

    try {
      const granted = await requestAudioPermission();

      if (!granted) {
        setNotice(
          'Autorise l\'accès au microphone dans les réglages de ton téléphone.'
        );
        return;
      }

      await startRecording(audioRecorder);
      notifyRecording(true);
      // ✅ Démarrer le collecteur
      waveformCollector.current.start(audioRecorder);
    } catch (e) {
      notifyRecording(false);
      setNotice(
        e instanceof AudioError
          ? e.message
          : 'Impossible d\'enregistrer le message vocal.'
      );
    }
  }

  function handleRetry(message: ChatMessage) {
    const pending: ChatMessage = {
      ...message,
      status: 'pending',
    };

    setNotice('');
    setMessages((previous) =>
      upsertMessages(previous, [pending])
    );

    if (pending.type === 'file') {
      const file = pendingFiles.current.get(pending.id);

      if (file) {
        void deliver(pending);
        return;
      }

      setNotice(
        'Impossible de réessayer : le fichier local n\'est plus disponible.'
      );

      setMessages((previous) =>
        upsertMessages(previous, [
          { ...message, status: 'failed' },
        ])
      );

      return;
    }

    if (pending.type === 'audio') {
      const audio = pendingAudios.current.get(pending.id);

      if (audio) {
        void deliver(pending);
        return;
      }

      setNotice(
        'Impossible de réessayer : le vocal local n\'est plus disponible.'
      );

      setMessages((previous) =>
        upsertMessages(previous, [
          { ...message, status: 'failed' },
        ])
      );

      return;
    }

    void deliver(pending);
  }

  function startEdit() {
    const target = actionsTarget;

    setActionsTarget(null);

    if (!target || !canEditMessage(target, myId)) {
      return;
    }

    stopTyping();
    setNotice('');
    setDraftImage(null);
    setReplyingTo(null);
    setEditing(target);
    setInput(target.content ?? '');
  }

  function cancelEdit() {
    setEditing(null);
    setInput('');
    setInputHeight(MIN_INPUT_HEIGHT);
  }

  function startReply() {
    const target = actionsTarget;

    setActionsTarget(null);

    if (!target) return;
    if (target.deleted_at || target.status === 'failed') {
      return;
    }

    stopTyping();
    setNotice('');
    setDraftImage(null);
    setEditing(null);
    setReplyingTo(target);
  }

  function cancelReply() {
    setReplyingTo(null);
  }

  async function handleSaveEdit() {
    if (!editing || savingEdit) return;

    const content = input.trim();

    if (!content) return;

    if (content === (editing.content ?? '')) {
      cancelEdit();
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
    } catch (e) {
      setNotice(editErrorMessage(e));
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDelete(message: ChatMessage) {
    setNotice('');

    if (message.status === 'failed') {
      pendingImages.current.delete(message.id);
      pendingFiles.current.delete(message.id);
      await removePendingTextMessage(message.id);

      setMessages((previous) =>
        previous.filter(
          (item) => item.id !== message.id
        )
      );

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
  }

  function confirmDelete() {
    const target = actionsTarget;

    setActionsTarget(null);

    if (target) void handleDelete(target);
  }

  async function handleUnblock() {
    const otherId = conversation?.other_user?.id;

    if (!otherId) return;

    try {
      await unblockUser(otherId);
      setBlockedByMe(false);
      setNotice('');
    } catch {
      setNotice(
        'Impossible de débloquer cet utilisateur. Réessaie.'
      );
    }
  }

  async function handleStartAudioCall() {
    if (
      !conversationId ||
      !conversation ||
      isGroup ||
      !conversation.other_user ||
      startingCall
    ) {
      return;
    }

    try {
      setStartingCall(true);

      const call = await startAudioCall(
        conversationId,
        conversation.other_user.id
      );

      router.push({
        pathname: '/call/[callId]',
        params: {
          callId: call.id,
          conversationId,
        },
      });
    } catch (e) {
      const message =
        e instanceof Error
          ? e.message
          : "Impossible de démarrer l'appel.";

      setNotice(message);
    } finally {
      setStartingCall(false);
    }
  }

  const name = isGroup
    ? conversation?.name || 'Groupe'
    : conversation?.other_user?.display_name ||
      conversation?.other_user?.username ||
      'Conversation';

  const headerAvatarUrl = isGroup
    ? conversation?.avatar_url ?? null
    : conversation?.other_user?.avatar_url ?? null;

  const canSend =
    input.trim().length > 0 && !!myId && !savingEdit;

  function renderMessage({ item }: { item: ChatMessage }) {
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
        onActions={setActionsTarget}
        onReply={isGroup ? setReplyingTo : undefined}
        onOpenImage={setViewer}
        onRetry={handleRetry}
      />
    );
  }

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ headerShown: false }} />

      <ConversationHeader
        onBack={() => router.back()}
        name={name}
        avatarUrl={headerAvatarUrl}
        rightAction={
          !isGroup && conversation?.other_user ? (
            <Pressable
              onPress={handleStartAudioCall}
              disabled={startingCall}
              hitSlop={8}
              accessibilityLabel="Démarrer un appel audio"
            >
              {startingCall ? (
                <ActivityIndicator
                  size="small"
                  color="#FF8A32"
                />
              ) : (
                <Ionicons
                  name="call-outline"
                  size={22}
                  color="#FFFFFF"
                />
              )}
            </Pressable>
          ) : undefined
        }
        showInfo={!!conversation}
        onPressInfo={
          isGroup
            ? () =>
                router.push({
                  pathname:
                    '/group/[conversationId]',
                  params: { conversationId },
                })
            : undefined
        }
      >
        {isGroup ? (
          <Text style={styles.groupSubtitle}>
            Groupe
          </Text>
        ) : (
          <PresenceLabel
            typing={peerTyping}
            recording={peerRecording}
            presence={presence}
            fallback={
              conversation?.other_user?.username
                ? `@${conversation.other_user.username}`
                : undefined
            }
          />
        )}
      </ConversationHeader>

      {!connected && !loading && !error && (
        <Text style={styles.banner}>
          Connexion en cours…
        </Text>
      )}

      {loading ? (
        <ActivityIndicator
          color="#FF8A32"
          size="large"
          style={styles.loader}
        />
      ) : error ? (
        <Text style={styles.error}>{error}</Text>
      ) : (
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={KEYBOARD_BEHAVIOR}
          keyboardVerticalOffset={0}
        >
          {messages.length === 0 ? (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>
                Aucun message pour le moment
              </Text>

              <Text style={styles.emptyText}>
                {isGroup
                  ? 'Écris le premier message dans ce groupe.'
                  : blockedByMe
                    ? 'Tu as bloqué cet utilisateur.'
                    : `Écris le premier message à ${name}.`}
              </Text>
            </View>
          ) : (
            <FlatList
              style={styles.flex}
              data={messages}
              extraData={receipts}
              inverted
              keyExtractor={(item) => item.id}
              renderItem={renderMessage}
              contentContainerStyle={styles.list}
              onEndReached={loadOlder}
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
          )}

          {!!notice && (
            <Text style={styles.notice}>
              {notice}
            </Text>
          )}

          {!isGroup && blockedByMe ? (
            <View
              style={[
                styles.blockedBar,
                {
                  paddingBottom: bottomPadding + 6,
                },
              ]}
            >
              <Text style={styles.blockedText}>
                Tu as bloqué cet utilisateur.
              </Text>

              <Pressable
                onPress={handleUnblock}
                hitSlop={8}
              >
                <Text style={styles.unblock}>
                  Débloquer
                </Text>
              </Pressable>
            </View>
          ) : draftImage ? (
            <ChatImageDraft
              uri={draftImage.uri}
              bottomPadding={bottomPadding}
              canSend={!!myId}
              onCancel={() => setDraftImage(null)}
              onSend={handleSendPhoto}
            />
          ) : draftFile ? (
            <ChatFileDraft
              file={draftFile}
              bottomPadding={bottomPadding}
              canSend={!!myId}
              onCancel={() => setDraftFile(null)}
              onSend={handleSendFile}
            />
          ) : (
            <View>
              {!!editing && (
                <ChatEditBanner
                  content={editing.content}
                  onCancel={cancelEdit}
                />
              )}

              {!!replyingTo && (
                <ChatReplyBanner
                  senderName={
                    senderName(replyingTo.sender_id) ??
                    (replyingTo.sender_id === myId
                      ? 'Toi'
                      : 'Inconnu')
                  }
                  preview={
                    replyingTo.type === 'image'
                      ? '📷 Photo'
                      : replyingTo.type === 'file'
                        ? '📎 Fichier'
                        : replyingTo.type === 'audio'
                          ? '🎙️ Message vocal'
                          : replyingTo.content ?? ''
                  }
                  onCancel={cancelReply}
                />
              )}

              <ChatComposer
                value={input}
                inputHeight={inputHeight}
                bottomPadding={bottomPadding}
                editing={!!editing}
                savingEdit={savingEdit}
                canSend={canSend}
                isRecording={audioRecorderState.isRecording}
                recordingDurationMs={
                  audioRecorderState.durationMillis
                }
                onChangeText={handleChangeText}
                onInputHeightChange={setInputHeight}
                onPickPhoto={handlePickPhoto}
                onPickFile={handlePickFile}
                onToggleRecording={handleToggleRecording}
                onSubmit={
                  editing ? handleSaveEdit : handleSend
                }
              />
            </View>
          )}
        </KeyboardAvoidingView>
      )}

      <ImageViewerModal
        target={viewer}
        onClose={() => setViewer(null)}
      />

      <MessageActionsModal
        target={
          actionsTarget
            ? {
                id: actionsTarget.id,
                preview:
                  actionsTarget.type === 'image'
                    ? '📷 Photo'
                    : actionsTarget.type === 'file'
                      ? '📎 Fichier'
                      : actionsTarget.type === 'audio'
                        ? '🎙️ Message vocal'
                        : actionsTarget.content ?? '',
                canEdit: canEditMessage(
                  actionsTarget,
                  myId
                ),
                failed:
                  actionsTarget.status === 'failed',
                canReply:
                  isGroup &&
                  !actionsTarget.deleted_at &&
                  actionsTarget.status !== 'failed',
              }
            : null
        }
        onEdit={startEdit}
        onDelete={confirmDelete}
        onReply={startReply}
        onClose={() => setActionsTarget(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },

  container: {
    flex: 1,
    backgroundColor: '#081426',
  },

  groupSubtitle: {
    color: '#A8B6C8',
    fontSize: 13,
  },

  banner: {
    backgroundColor: '#10223A',
    color: '#FF8A32',
    textAlign: 'center',
    paddingVertical: 6,
    fontSize: 12,
  },

  loader: {
    marginTop: 40,
  },

  moreLoader: {
    marginVertical: 12,
  },

  list: {
    paddingHorizontal: 14,
    paddingVertical: 12,
  },

  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 30,
  },

  emptyTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '600',
    textAlign: 'center',
  },

  emptyText: {
    color: '#A8B6C8',
    marginTop: 10,
    textAlign: 'center',
  },

  notice: {
    color: '#FF8A32',
    textAlign: 'center',
    fontSize: 13,
    paddingHorizontal: 20,
    paddingBottom: 8,
  },

  blockedBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: '#10223A',
  },

  blockedText: {
    color: '#A8B6C8',
  },

  unblock: {
    color: '#FF8A32',
    fontWeight: '700',
  },

  error: {
    color: '#FF8A32',
    marginTop: 30,
    paddingHorizontal: 20,
    textAlign: 'center',
  },
});





