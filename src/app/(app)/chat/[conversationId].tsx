

import ChatPendingAudioBanner from '@/features/messages/components/ChatPendingAudioBanner';
import ChatReplyBanner from '@/features/messages/components/ChatReplyBanner';
import ConversationMessageList from '@/features/messages/components/ConversationMessageList';
import type { ChatMessage } from '@/features/messages/types/chat-message';
import { Ionicons } from '@expo/vector-icons';

import {
  Stack,
  useFocusEffect,
  useLocalSearchParams,
  useNavigation,
  useRouter,
} from 'expo-router';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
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
import TranslationSettingsModal from '@/features/messages/components/TranslationSettingsModal';
import { useChatAudioRecorder } from '@/features/messages/hooks/useChatAudioRecorder';
import { useChatDrafts } from '@/features/messages/hooks/useChatDrafts';
import { useConversation } from '@/features/messages/hooks/useConversation';
import { useConversationTranslationSettings } from '@/features/messages/hooks/useConversationTranslationSettings';
import { useMessageActions } from '@/features/messages/hooks/useMessageActions';
import { useMessageTranslations } from '@/features/messages/hooks/useMessageTranslations';
import { useSendMessage } from '@/features/messages/hooks/useSendMessage';
import { canTranslateMessage } from '@/features/messages/utils/translation.utils';
import type { PreparedAudio } from '@/services/audio.service';
import { AudioError } from '@/services/audio.service';
import type { PreparedFile } from '@/services/file.service';
import type { PreparedImage } from '@/services/media.service';

import { removePendingTextMessage } from '@/services/offline-messages.service';

import {
  canEditMessage,
  upsertMessages,
} from '@/features/messages/utils/chat-message.utils';

import { unblockUser } from '@/services/block.service';

import { GROUP_CALLS_ENABLED } from '@/features/calls/config';
import {
  CallError,
  startAudioCall,
  startGroupCall,
  startVideoCall,
} from '@/services/call.service';
import { getGroupMembers } from '@/services/group.service';
import {
  deletePendingAudio,
  getPendingAudio,
  savePendingAudio,
  type PendingAudioMetadata,
} from '@/services/pending-audio.service';

import ConversationHeader from '@/features/messages/components/ConversationHeader';
import type { ViewerTarget } from '@/features/messages/components/ImageViewerModal';
import ImageViewerModal from '@/features/messages/components/ImageViewerModal';
import MessageActionsModal from '@/features/messages/components/MessageActionsModal';
import { useConversationLive } from '@/features/messages/hooks/useConversationLive';
import PresenceLabel from '@/features/presence/components/PresenceLabel';
import { useContactPresence } from '@/features/presence/hooks/useContactPresence';
import { useActiveConversation } from '@/hooks/useActiveConversation';
import { useKeyboardVisible } from '@/hooks/useKeyboardVisible';
import { useMyProfile } from '@/hooks/useMyProfile';
import { useUserSettings } from '@/hooks/useUserSettings';
import { dismissNotificationsByConversationId } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';

const KEYBOARD_BEHAVIOR: 'padding' | undefined = 'padding';

const MIN_INPUT_HEIGHT = 44;

export default function ConversationScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const keyboardVisible = useKeyboardVisible();
  const { conversationId } = useLocalSearchParams<{
    conversationId: string;
  }>();

  useActiveConversation(conversationId);

  useEffect(() => {
    if (!conversationId) return;
    void dismissNotificationsByConversationId(conversationId);
  }, [conversationId]);

  const [input, setInput] = useState('');
  const [inputHeight, setInputHeight] = useState(
    MIN_INPUT_HEIGHT
  );
  const drafts = useChatDrafts();
  const [startingCall, setStartingCall] = useState(false);
  const [viewer, setViewer] = useState<ViewerTarget | null>(
    null
  );
  const [translationSettingsVisible, setTranslationSettingsVisible] =
    useState(false);
  const [notice, setNotice] = useState('');
  const [pendingAudio, setPendingAudio] = useState<PendingAudioMetadata | null>(null);
  const [pendingAudioLoading, setPendingAudioLoading] = useState(false);

  const pendingImages = useRef(
    new Map<string, PreparedImage>()
  );
  const pendingFiles = useRef(
    new Map<string, PreparedFile>()
  );
  const pendingAudios = useRef(
    new Map<string, PreparedAudio>()
  );

  const conversationState = useConversation({
    conversationId,
    onRealtimeConnected: undefined,
    onAppActive: undefined,
  });

  const {
    conversation: conversationSummary,
    myId,
    messages,
    loading,
    loadingMore,
    connected,
    blockedByMe,
    error,
    setMessages,
    setBlockedByMe,
  } = conversationState;

  const actions = useMessageActions({
    myId,
    setMessages,
    setNotice,
    onDeleteFailed: (message) => {
      pendingImages.current.delete(message.id);
      pendingFiles.current.delete(message.id);
      void removePendingTextMessage(message.id);

      setMessages((previous) =>
        previous.filter((item) => item.id !== message.id)
      );
    },
  });

  const translationSettings = useConversationTranslationSettings(conversationId);
  const translations = useMessageTranslations(
    messages,
    translationSettings.targetLanguage
  );

  const { settings } = useUserSettings();
  const typingEnabled =
    settings?.typing_indicator_enabled ?? true;

  const myProfile = useMyProfile();
  const myName =
    myProfile?.display_name || myProfile?.username || undefined;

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
    myId: myId ?? undefined,
    myName,
  });

  const isGroup = conversationSummary?.type === 'group';

  const serverPresence = useContactPresence(
    isGroup ? undefined : conversationSummary?.other_user?.id
  );

  // Présence temps réel reçue par Realtime dans la conversation active,
  // avec fallback sur le polling serveur.
  const presence = peerPresence ?? serverPresence;

  const send = useSendMessage({
    conversationId,
    myId,
    setMessages,
    setNotice,
    stopTyping,
    actions: {
      replyingTo: actions.replyingTo,
      cancelReply: actions.cancelReply,
    },
    pendingImages,
    pendingFiles,
    pendingAudios,
  });

  const audioRecorder = useChatAudioRecorder(notifyRecording);
  const audioRecorderRef = useRef(audioRecorder);

  const handleMarkRead = useCallback(() => {
    conversationState.markRead();
    announceRead();
  }, [conversationState, announceRead]);

  const saveCurrentRecordingAsPending = useCallback(async () => {
    if (!conversationId || !audioRecorder.isRecording) return null;

    const result = await audioRecorder.stopRecordingAndReturn();
    if (!result?.prepared) return null;

    const { prepared, waveform } = result;
    const durationMs = Math.round(prepared.durationMs);
    if (durationMs < 500) {
      void deletePendingAudio(conversationId);
      setPendingAudio(null);
      return null;
    }

    const metadata = await savePendingAudio(
      conversationId,
      prepared.uri,
      durationMs,
      prepared.size,
      waveform,
      {
        replyToId: actions.replyingTo?.id ?? null,
        mimeType: prepared.mimeType,
      }
    );

    setPendingAudio(metadata);
    actions.cancelReply();
    return metadata;
  }, [conversationId, audioRecorder, actions]);
  const saveRecordingRef = useRef(saveCurrentRecordingAsPending);
  const incomingCallsChannelRemovalRef = useRef<Promise<boolean> | null>(null);
  const groupParticipantsChannelRemovalRef = useRef<Promise<boolean> | null>(null);

  useLayoutEffect(() => {
    audioRecorderRef.current = audioRecorder;
    saveRecordingRef.current = saveCurrentRecordingAsPending;
  }, [audioRecorder, saveCurrentRecordingAsPending]);

  const handleSendPendingAudio = useCallback(async () => {
    if (!pendingAudio || pendingAudioLoading) return;

    setPendingAudioLoading(true);

    const prepared: PreparedAudio = {
      uri: pendingAudio.uri,
      durationMs: pendingAudio.durationMs,
      size: pendingAudio.size,
      extension: pendingAudio.extension,
      mimeType: pendingAudio.mimeType,
      waveform: pendingAudio.waveform,
    };

    if (pendingAudio.replyToId) {
      actions.setReplyingTo(
        messages.find((m) => m.id === pendingAudio.replyToId) ?? null
      );
    }

    try {
      await send.sendAudio(prepared, pendingAudio.waveform);
      await deletePendingAudio(conversationId);
      setPendingAudio(null);
    } catch (e) {
      setNotice(
        e instanceof AudioError
        ? e.message
        : 'Unable to send the voice message.'
      );
    } finally {
      setPendingAudioLoading(false);
    }
  }, [pendingAudio, pendingAudioLoading, messages, send, conversationId, actions]);

  const handleDeletePendingAudio = useCallback(async () => {
    if (!conversationId) return;
    await deletePendingAudio(conversationId);
    setPendingAudio(null);
  }, [conversationId]);

  useEffect(() => {
    if (messages.length > 0) {
      handleMarkRead();
    }
  }, [messages.length, handleMarkRead]);

  useEffect(() => {
    if (!conversationId) return;

    let active = true;
    void getPendingAudio(conversationId).then((metadata) => {
      if (active && metadata) setPendingAudio(metadata);
    });

    return () => {
      active = false;
    };
  }, [conversationId]);

  useFocusEffect(
    useCallback(() => {
      const unsubscribe = navigation.addListener('beforeRemove' as never, async (e: { preventDefault: () => void; data: { action: unknown } }) => {
        if (!conversationId || !audioRecorder.isRecording) return;

        e.preventDefault();
        await saveCurrentRecordingAsPending();
        navigation.dispatch(e.data.action as never);
      });

      return () => unsubscribe();
    }, [navigation, conversationId, audioRecorder.isRecording, saveCurrentRecordingAsPending])
  );

  useEffect(() => {
    if (!myId) return;

    let active = true;
    let channel: ReturnType<typeof import('@/lib/supabase').supabase.channel> | null = null;
    const channelName = `incoming-calls-recording:${myId}`;

    async function subscribe() {
      const previousRemoval = incomingCallsChannelRemovalRef.current;
      if (previousRemoval) {
        const removed = await previousRemoval;
        if (!removed) return;
        if (incomingCallsChannelRemovalRef.current === previousRemoval) {
          incomingCallsChannelRemovalRef.current = null;
        }
      }
      if (!active) return;

      channel = supabase.channel(channelName);
      channel
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'calls',
            filter: `callee_id=eq.${myId}`,
          },
          (payload) => {
            const call = payload.new as import('@/services/call.service').Call;
            if (call.status === 'ringing' && audioRecorderRef.current.isRecording) {
              void saveRecordingRef.current();
            }
          }
        )
        .subscribe();
    }

    void subscribe();

    return () => {
      active = false;
      if (channel) {
        const channelToRemove = channel;
        channel = null;
        incomingCallsChannelRemovalRef.current = (async () => {
          const status = await supabase.removeChannel(channelToRemove);
          if (status !== 'ok') {
            console.error(
              `Failed to remove Realtime channel ${channelName}: ${status}`
            );
            return false;
          }
          return true;
        })();
      }
    };
  }, [myId]);

  useEffect(() => {
    if (!myId || !GROUP_CALLS_ENABLED) return;

    let active = true;
    let channel: ReturnType<typeof import('@/lib/supabase').supabase.channel> | null = null;
    const channelName = `incoming-group-calls-recording:${myId}`;

    async function subscribe() {
      const previousRemoval = groupParticipantsChannelRemovalRef.current;
      if (previousRemoval) {
        const removed = await previousRemoval;
        if (!removed) return;
        if (groupParticipantsChannelRemovalRef.current === previousRemoval) {
          groupParticipantsChannelRemovalRef.current = null;
        }
      }
      if (!active) return;

      channel = supabase.channel(channelName);
      channel
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'call_participants',
            filter: `user_id=eq.${myId}`,
          },
          (payload) => {
            const participant = payload.new as {
              status: import('@/services/call.service').CallParticipantStatus;
            };
            if (
              participant.status === 'invited' &&
              audioRecorderRef.current.isRecording
            ) {
              void saveRecordingRef.current();
            }
          }
        )
        .subscribe();
    }

    void subscribe();

    return () => {
      active = false;
      if (channel) {
        const channelToRemove = channel;
        channel = null;
        groupParticipantsChannelRemovalRef.current = (async () => {
          const status = await supabase.removeChannel(channelToRemove);
          if (status !== 'ok') {
            console.error(
              `Failed to remove Realtime channel ${channelName}: ${status}`
            );
            return false;
          }
          return true;
        })();
      }
    };
  }, [myId]);

  const bottomPadding = keyboardVisible
    ? 8
    : Math.max(insets.bottom, 8) + 8;

  function handleChangeText(value: string) {
    setInput(value);

    if (actions.editing) return;

    if (value.trim().length > 0) {
      notifyTyping();
    } else {
      stopTyping();
    }
  }

  async function handleToggleRecording() {
    if (audioRecorder.isRecording) {
      await audioRecorder.stopRecording(
        (prepared, waveform) => send.sendAudio(prepared, waveform),
        (e) =>
          setNotice(
            e instanceof AudioError
              ? e.message
              : 'Unable to send the voice message.'
          )
      );
      return;
    }

    if (pendingAudio) {
      await deletePendingAudio(conversationId);
      setPendingAudio(null);
    }

    await audioRecorder.startRecording(undefined, (e) =>
      setNotice(
        e instanceof AudioError
          ? e.message
          : 'Unable to save the voice message.'
      )
    );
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
        void send.deliver(pending);
        return;
      }

      setNotice(
        'Unable to retry: the local file is no longer available.'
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
        void send.deliver(pending);
        return;
      }

      setNotice(
        'Unable to retry: the local audio is no longer available.'
      );

      setMessages((previous) =>
        upsertMessages(previous, [
          { ...message, status: 'failed' },
        ])
      );

      return;
    }

    void send.deliver(pending);
  }

  async function handleUnblock() {
    const otherId = conversationSummary?.other_user?.id;

    if (!otherId) return;

    try {
      await unblockUser(otherId);
      setBlockedByMe(false);
      setNotice('');
    } catch {
      setNotice(
        'Unable to unblock this user. Try again.'
      );
    }
  }

  function getGroupCallErrorMessage(error: unknown): string {
    const code =
      error instanceof CallError
        ? error.code
        : error instanceof Error
          ? error.message
          : '';

    if (code.includes('call_already_active') || code.includes('call_already_ringing')) {
      return 'A call is already in progress in this conversation.';
    }

    if (code.includes('user_already_in_call')) {
      return 'A call is already in progress.';
    }

    if (code.includes('no_invitees')) {
      return 'No members to call in this group.';
    }

    if (code.includes('invitee_not_member')) {
      return 'Some invitees are no longer in this group.';
    }

    if (code.includes('forbidden')) {
      return "You don't have permission to start this call.";
    }

    return 'Unable to start the call.';
  }

  async function handleStartCall(mode: 'audio' | 'video') {
    if (
      !conversationId ||
      !conversationSummary ||
      startingCall
    ) {
      return;
    }

    if (!isGroup && !conversationSummary.other_user) {
      return;
    }

    try {
      setStartingCall(true);

      let call: import('@/services/call.service').Call;

      if (isGroup) {
        const members = await getGroupMembers(conversationId);
        const inviteeIds = members
          .map((m) => m.user_id)
          .filter((id) => id !== myId);

        if (inviteeIds.length === 0) {
          setNotice('No members available to call in this group.');
          return;
        }

        const confirmed = await new Promise<boolean>((resolve) => {
          const count = inviteeIds.length;
          const message =
            count === 1
              ? 'This will ring 1 member.'
              : `This will ring ${count} members.`;
          Alert.alert(
            'Call the group?',
            message,
            [
              {
                text: 'Cancel',
                style: 'cancel',
                onPress: () => resolve(false),
              },
              {
                text: 'Call',
                onPress: () => resolve(true),
              },
            ],
            { cancelable: false }
          );
        });

        if (!confirmed) {
          return;
        }

        call = await startGroupCall(conversationId, mode, inviteeIds);
      } else {
        if (!conversationSummary.other_user) {
          return;
        }

        const startFn = mode === 'video' ? startVideoCall : startAudioCall;
        call = await startFn(
          conversationId,
          conversationSummary.other_user.id
        );
      }

      router.push({
        pathname: '/call/[callId]',
        params: {
          callId: call.id,
          conversationId,
        },
      });
    } catch (e) {
      const message = isGroup
        ? getGroupCallErrorMessage(e)
        : e instanceof Error
          ? e.message
          : 'Unable to start the call.';

      setNotice(message);
    } finally {
      setStartingCall(false);
    }
  }

  function handleStartAudioCall() {
    return handleStartCall('audio');
  }

  function handleStartVideoCall() {
    return handleStartCall('video');
  }

  const name = isGroup
    ? conversationSummary?.name || 'Group'
    : conversationSummary?.other_user?.display_name ||
      conversationSummary?.other_user?.username ||
      'Chat';

  const headerAvatarUrl = isGroup
    ? conversationSummary?.avatar_url ?? null
    : conversationSummary?.other_user?.avatar_url ?? null;

  const canSend =
    input.trim().length > 0 && !!myId && !actions.savingEdit;

  const showCallButtons =
    !!conversationSummary &&
    (isGroup ? GROUP_CALLS_ENABLED : !!conversationSummary.other_user);

  function renderCallButtons() {
    return (
      <View style={styles.headerActions}>
        <Pressable
          onPress={() => setTranslationSettingsVisible(true)}
          hitSlop={8}
          accessibilityLabel="Translation settings"
        >
          <Ionicons name="language-outline" size={22} color="#FFFFFF" />
        </Pressable>

        <Pressable
          onPress={handleStartAudioCall}
          disabled={startingCall}
          hitSlop={8}
          accessibilityLabel="Start voice call"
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
        {!isGroup && (
          <Pressable
            onPress={handleStartVideoCall}
            disabled={startingCall}
            hitSlop={8}
            accessibilityLabel="Start video call"
          >
            {startingCall ? (
              <ActivityIndicator
                size="small"
                color="#FF8A32"
              />
            ) : (
              <Ionicons
                name="videocam-outline"
                size={22}
                color="#FFFFFF"
              />
            )}
          </Pressable>
        )}
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ headerShown: false }} />

      <ConversationHeader
        onBack={() => router.back()}
        name={name}
        avatarUrl={headerAvatarUrl}
        rightAction={showCallButtons ? renderCallButtons() : undefined}
        showInfo={!!conversationSummary}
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
            Group
          </Text>
        ) : (
          <PresenceLabel
            typing={peerTyping}
            recording={peerRecording}
            presence={presence}
            fallback={
              conversationSummary?.other_user?.username
                ? `@${conversationSummary.other_user.username}`
                : undefined
            }
          />
        )}
      </ConversationHeader>

      {!connected && !loading && !error && (
        <Text style={styles.banner}>
          Connecting…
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
                No messages yet
              </Text>

              <Text style={styles.emptyText}>
                {isGroup
                  ? 'Write the first message in this group.'
                  : blockedByMe
                    ? 'You have blocked this user.'
                    : `Write the first message to ${name}.`}
              </Text>
            </View>
          ) : (
            <ConversationMessageList
              messages={messages}
              myId={myId}
              isGroup={isGroup}
              receipts={receipts}
              senderName={conversationState.senderName}
              messagesRef={conversationState.messagesRef}
              loadingMore={loadingMore}
              onLoadOlder={conversationState.loadOlder}
              onRetry={handleRetry}
              onActions={actions.setActionsTarget}
              onReply={actions.setReplyingTo}
              onOpenImage={setViewer}
              translations={translations.states}
              targetLanguage={translationSettings.targetLanguage}
              onTranslate={translations.requestTranslation}
              onToggleTranslation={translations.toggleVisibility}
              onRetryTranslation={translations.retry}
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
                You have blocked this user.
              </Text>

              <Pressable
                onPress={handleUnblock}
                hitSlop={8}
              >
                <Text style={styles.unblock}>
                  Unblock
                </Text>
              </Pressable>
            </View>
          ) : pendingAudio ? (
            <ChatPendingAudioBanner
              uri={pendingAudio.uri}
              durationMs={pendingAudio.durationMs}
              onDelete={handleDeletePendingAudio}
              onSend={handleSendPendingAudio}
              disabled={pendingAudioLoading}
            />
          ) : drafts.draftImage ? (
            <ChatImageDraft
              uri={drafts.draftImage.uri}
              bottomPadding={bottomPadding}
              canSend={!!myId}
              onCancel={drafts.clearImage}
              onSend={() => send.sendImage(drafts.draftImage, drafts.clearImage)}
            />
          ) : drafts.draftFile ? (
            <ChatFileDraft
              file={drafts.draftFile}
              bottomPadding={bottomPadding}
              canSend={!!myId}
              onCancel={drafts.clearFile}
              onSend={() => send.sendFile(drafts.draftFile, drafts.clearFile)}
            />
          ) : (
            <View>
              {!!actions.editing && (
                <ChatEditBanner
                  content={actions.editing.content}
                  onCancel={() => {
                    actions.cancelEdit();
                    setInput('');
                    setInputHeight(MIN_INPUT_HEIGHT);
                  }}
                />
              )}

              {!!actions.replyingTo && (
                <ChatReplyBanner
                  senderName={
                    conversationState.senderName(actions.replyingTo.sender_id) ??
                    (actions.replyingTo.sender_id === myId
                      ? 'You'
                      : 'Unknown')
                  }
                  preview={
                    actions.replyingTo.type === 'image'
                      ? '📷 Photo'
                      : actions.replyingTo.type === 'file'
                        ? '📎 File'
                        : actions.replyingTo.type === 'audio'
                          ? '🎙️ Voice message'
                          : actions.replyingTo.content ?? ''
                  }
                  onCancel={actions.cancelReply}
                />
              )}

              <ChatComposer
                value={input}
                inputHeight={inputHeight}
                bottomPadding={bottomPadding}
                editing={!!actions.editing}
                savingEdit={actions.savingEdit}
                canSend={canSend}
                isRecording={audioRecorder.isRecording}
                recordingDurationMs={
                  audioRecorder.durationMs
                }
                onChangeText={handleChangeText}
                onInputHeightChange={setInputHeight}
                onPickPhoto={(source) => drafts.pickPhoto(source, setNotice)}
                onPickFile={() => drafts.pickFile(setNotice)}
                onToggleRecording={handleToggleRecording}
                onSubmit={
                  actions.editing
                    ? () => actions.handleSaveEdit(input, () => { setInput(''); setInputHeight(MIN_INPUT_HEIGHT); })
                    : () => send.sendText(input.trim(), { setInput, setInputHeight, minInputHeight: MIN_INPUT_HEIGHT })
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
          actions.actionsTarget
            ? {
                id: actions.actionsTarget.id,
                preview:
                  actions.actionsTarget.type === 'image'
                    ? '📷 Photo'
                    : actions.actionsTarget.type === 'file'
                      ? '📎 File'
                      : actions.actionsTarget.type === 'audio'
                        ? '🎙️ Voice message'
                        : actions.actionsTarget.content ?? '',
                canEdit: canEditMessage(
                  actions.actionsTarget,
                  myId
                ),
                failed:
                  actions.actionsTarget.status === 'failed',
                canReply:
                  !actions.actionsTarget.deleted_at &&
                  actions.actionsTarget.status !== 'failed',
                canTranslate: canTranslateMessage(
                  actions.actionsTarget,
                  translationSettings.targetLanguage
                ),
              }
            : null
        }
        onEdit={actions.startEdit}
        onDelete={actions.confirmDelete}
        onReply={actions.startReply}
        onTranslate={() => {
          if (actions.actionsTarget) {
            translations.requestTranslation(actions.actionsTarget.id);
          }
          actions.setActionsTarget(null);
        }}
        onClose={() => actions.setActionsTarget(null)}
      />

      <TranslationSettingsModal
        visible={translationSettingsVisible}
        currentLanguage={translationSettings.targetLanguage}
        saving={translationSettings.saving}
        onSelect={async (language) => {
          await translationSettings.setTargetLanguage(language);
          setTranslationSettingsVisible(false);
        }}
        onClose={() => setTranslationSettingsVisible(false)}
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

  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
  },

  error: {
    color: '#FF8A32',
    marginTop: 30,
    paddingHorizontal: 20,
    textAlign: 'center',
  },
});
