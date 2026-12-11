import { useEffect, useRef, useState, useCallback } from 'react';
import { AppState } from 'react-native';
import type { ConversationSummary } from '@/services/conversation.service';
import {
  getConversationById,
  getCurrentUserId,
} from '@/services/conversation.service';
import { getGroupMembers } from '@/services/group.service';
import {
  getMessages,
  markConversationRead,
  subscribeToConversationMessages,
  type Message,
} from '@/services/message.service';
import { isUserBlocked } from '@/services/block.service';
import { upsertMessages } from '@/features/messages/utils/chat-message.utils';
import type { ChatMessage } from '@/features/messages/types/chat-message';

export type UseConversationOptions = {
  conversationId: string | undefined;
  /** Appelé lorsque le canal Realtime vient de se reconnecter. */
  onRealtimeConnected?: () => void;
  /** Appelé quand l'application revient au premier plan. */
  onAppActive?: () => void;
};

export type UseConversationResult = {
  conversation: ConversationSummary | null;
  myId: string | null;
  messages: ChatMessage[];
  memberNames: Map<string, string>;
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  connected: boolean;
  blockedByMe: boolean;
  setBlockedByMe: React.Dispatch<React.SetStateAction<boolean>>;
  error: string;
  setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  markRead: () => void;
  syncLatest: () => Promise<void>;
  loadOlder: () => Promise<void>;
  senderName: (senderId: string) => string | null;
  messagesRef: React.MutableRefObject<ChatMessage[]>;
};

const MESSAGE_PAGE_SIZE = 30;

/**
 * Hook dédié au chargement, à la pagination et au suivi temps réel
 * d'une conversation.
 */
export function useConversation({
  conversationId,
  onRealtimeConnected,
  onAppActive,
}: UseConversationOptions): UseConversationResult {
  const [conversation, setConversation] =
    useState<ConversationSummary | null>(null);
  const [myId, setMyId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [memberNames, setMemberNames] = useState<Map<string, string>>(
    new Map()
  );
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [connected, setConnected] = useState(true);
  const [blockedByMe, setBlockedByMe] = useState(false);
  const [error, setError] = useState('');

  const messagesRef = useRef<ChatMessage[]>([]);
  const onRealtimeConnectedRef = useRef(onRealtimeConnected);
  const onAppActiveRef = useRef(onAppActive);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    onRealtimeConnectedRef.current = onRealtimeConnected;
    onAppActiveRef.current = onAppActive;
  }, [onRealtimeConnected, onAppActive]);

  const senderName = useCallback(
    (senderId: string) => memberNames.get(senderId) ?? null,
    [memberNames]
  );

  const markRead = useCallback(() => {
    if (!conversationId) return;

    markConversationRead(conversationId).catch((e) => {
      console.warn('[Yacu Chat] markConversationRead failed:', e);
    });
  }, [conversationId]);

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

  const loadInitial = useCallback(async () => {
    if (!conversationId) {
      setError('Conversation manquante.');
      setLoading(false);
      return;
    }

    let active = true;

    try {
      const [conversationResult, userId, firstPage] =
        await Promise.all([
          getConversationById(conversationId),
          getCurrentUserId(),
          getMessages(conversationId),
        ]);

      let members: {
        user_id: string;
        display_name: string | null;
        username: string;
      }[] = [];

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
        setError('Conversation introuvable ou accès refusé.');
        return;
      }

      const otherId = conversationResult.other_user?.id;

      const blocked = otherId
        ? await isUserBlocked(otherId).catch(() => false)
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

      setHasMore(firstPage.length === MESSAGE_PAGE_SIZE);

      markRead();
    } catch {
      if (active) {
        setError('Impossible de charger cette conversation.');
      }
    } finally {
      if (active) setLoading(false);
    }
  }, [conversationId, markRead]);

  const loadOlder = useCallback(async () => {
    if (!conversationId || loadingMore || !hasMore) return;

    const oldestSent = [...messagesRef.current]
      .reverse()
      .find((message) => message.status === 'sent');

    if (!oldestSent) return;

    setLoadingMore(true);

    try {
      const page = await getMessages(conversationId, oldestSent.created_at);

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
  }, [conversationId, hasMore, loadingMore]);

  // Chargement initial
  useEffect(() => {
    // Le chargement initial est un effet légitime de synchronisation avec Supabase.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadInitial();
  }, [loadInitial]);

  // Abonnement Realtime aux messages de la conversation
  useEffect(() => {
    if (!conversationId) return;

    const unsubscribe = subscribeToConversationMessages(conversationId, {
      onInsert: (message: Message) => {
        setMessages((previous) =>
          upsertMessages(previous, [
            { ...message, status: 'sent' },
          ])
        );

        markRead();
      },
      onUpdate: (message: Message) => {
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
          onRealtimeConnectedRef.current?.();
        }
      },
    });

    return unsubscribe;
  }, [conversationId, markRead, syncLatest]);

  // Synchronisation au retour au premier plan
  useEffect(() => {
    const subscription = AppState.addEventListener(
      'change',
      (state) => {
        if (state === 'active') {
          markRead();
          void syncLatest();
          onAppActiveRef.current?.();
        }
      }
    );

    return () => subscription.remove();
  }, [markRead, syncLatest]);

  // Marquer comme lu quand des messages arrivent
  useEffect(() => {
    if (messages.length > 0) {
      markRead();
    }
  }, [messages.length, markRead]);

  return {
    conversation,
    myId,
    messages,
    memberNames,
    loading,
    loadingMore,
    hasMore,
    connected,
    blockedByMe,
    setBlockedByMe,
    error,
    setMessages,
    markRead,
    syncLatest,
    loadOlder,
    senderName,
    messagesRef,
  };
}
