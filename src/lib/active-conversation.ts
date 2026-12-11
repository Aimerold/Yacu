let activeConversationId: string | null = null;

const listeners = new Set<(conversationId: string | null) => void>();

/** Mémorise la conversation actuellement ouverte à l'écran (null si aucune). */
export function setActiveConversationId(conversationId: string | null): void {
  activeConversationId = conversationId;
  listeners.forEach((listener) => listener(conversationId));
}

export function getActiveConversationId(): string | null {
  return activeConversationId;
}

/** S'abonne aux changements de conversation active. */
export function addActiveConversationListener(
  listener: (conversationId: string | null) => void
): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}
