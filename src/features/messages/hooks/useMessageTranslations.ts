import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatMessage } from '@/features/messages/types/chat-message';
import {
  getTranslationsForMessages,
  translateMessage,
  type TranslationLanguage,
  type MessageTranslation,
} from '@/services/translation.service';
import {
  canTranslateMessage,
  initialTranslationState,
  isTranslationStale,
  type TranslationState,
} from '@/features/messages/utils/translation.utils';

export type UseMessageTranslationsResult = {
  states: Map<string, TranslationState>;
  requestTranslation: (messageId: string) => Promise<void>;
  toggleVisibility: (messageId: string) => void;
  retry: (messageId: string) => Promise<void>;
  refreshCache: () => Promise<void>;
};

export function useMessageTranslations(
  messages: ChatMessage[],
  targetLanguage: TranslationLanguage | null
): UseMessageTranslationsResult {
  const [states, setStates] = useState<Map<string, TranslationState>>(
    () => new Map()
  );
  const statesRef = useRef(states);

  useEffect(() => {
    statesRef.current = states;
  }, [states]);

  const setState = useCallback((messageId: string, patch: Partial<TranslationState>) => {
    setStates((previous) => {
      const next = new Map(previous);
      const current = next.get(messageId) ?? initialTranslationState(messageId);
      next.set(messageId, { ...current, ...patch });
      return next;
    });
  }, []);

  const refreshCache = useCallback(async () => {
    if (!targetLanguage) return;

    const textMessages = messages.filter((message) =>
      canTranslateMessage(message, targetLanguage)
    );

    if (textMessages.length === 0) return;

    const messageIds = textMessages.map((message) => message.id);

    try {
      const translations = await getTranslationsForMessages(
        messageIds,
        targetLanguage
      );

      const byMessageId = new Map<string, MessageTranslation>();
      for (const translation of translations) {
        byMessageId.set(translation.message_id, translation);
      }

      setStates((previous) => {
        const next = new Map(previous);

        for (const message of textMessages) {
          const cached = byMessageId.get(message.id);
          const current = next.get(message.id);

          if (!cached) {
            // Si aucune traduction en cache et qu'aucun état local n'existe,
            // on initialise un état vide pour permettre l'affichage d'un état vide.
            if (!current) {
              next.set(message.id, initialTranslationState(message.id));
            }
            continue;
          }

          const newState: TranslationState = {
            messageId: message.id,
            translatedText: cached.translated_text,
            sourceLanguage: cached.source_language,
            loading: false,
            error: false,
            visible: current?.visible ?? true,
            createdAt: cached.created_at,
          };

          // Si le message a été édité après la traduction, on considère
          // la traduction comme périmée et on la masque jusqu'à une nouvelle
          // demande explicite.
          if (isTranslationStale(message, newState)) {
            newState.translatedText = null;
            newState.sourceLanguage = null;
            newState.createdAt = null;
            newState.visible = true;
          }

          next.set(message.id, newState);
        }

        return next;
      });
    } catch {
      // Les traductions en cache ne sont pas bloquantes : on laisse
      // l'utilisateur demander manuellement une traduction si besoin.
    }
  }, [messages, targetLanguage]);

  // Quand la langue cible change, on réinitialise les traductions affichées
  // pour éviter d’afficher des traductions d’une langue précédente.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setStates(new Map());
  }, [targetLanguage]);

  useEffect(() => {
    // Synchronisation avec les traductions déjà en cache côté serveur.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refreshCache();
  }, [refreshCache]);

  const requestTranslation = useCallback(
    async (messageId: string) => {
      if (!targetLanguage) return;

      const message = messages.find((item) => item.id === messageId);
      if (!message || !canTranslateMessage(message, targetLanguage)) return;

      const current = statesRef.current.get(messageId);
      if (current?.loading) return;

      setState(messageId, { loading: true, error: false });

      try {
        const result = await translateMessage(messageId, targetLanguage);
        setState(messageId, {
          translatedText: result.translated_text,
          sourceLanguage: result.source_language,
          loading: false,
          error: false,
          visible: true,
        });
      } catch {
        setState(messageId, { loading: false, error: true });
      }
    },
    [messages, targetLanguage, setState]
  );

  const retry = useCallback(
    async (messageId: string) => {
      await requestTranslation(messageId);
    },
    [requestTranslation]
  );

  const toggleVisibility = useCallback(
    (messageId: string) => {
      const current = statesRef.current.get(messageId);
      if (!current) return;

      setState(messageId, { visible: !current.visible });
    },
    [setState]
  );

  return {
    states,
    requestTranslation,
    toggleVisibility,
    retry,
    refreshCache,
  };
}
