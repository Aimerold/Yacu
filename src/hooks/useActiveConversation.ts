import { useEffect } from 'react';
import { setActiveConversationId } from '@/lib/active-conversation';
import { dismissNotificationsByConversationId } from '@/lib/notifications';

/** À appeler depuis l'écran de conversation : elle est « ouverte » tant qu'il est affiché. */
export function useActiveConversation(conversationId: string | undefined): void {
  useEffect(() => {
    setActiveConversationId(conversationId ?? null);

    // Supprimer les notifications push de cette conversation lorsqu'elle est
    // ouverte, même si l'utilisateur n'a pas cliqué sur la notification.
    if (conversationId) {
      void dismissNotificationsByConversationId(conversationId);
    }

    return () => {
      setActiveConversationId(null);
    };
  }, [conversationId]);
}


