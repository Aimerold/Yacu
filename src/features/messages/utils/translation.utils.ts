import type { ChatMessage } from '@/features/messages/types/chat-message';

export type TranslationState = {
  messageId: string;
  translatedText: string | null;
  sourceLanguage: string | null;
  loading: boolean;
  error: boolean;
  visible: boolean;
  createdAt: string | null;
};

export function initialTranslationState(messageId: string): TranslationState {
  return {
    messageId,
    translatedText: null,
    sourceLanguage: null,
    loading: false,
    error: false,
    visible: true,
    createdAt: null,
  };
}

export function canTranslateMessage(
  message: ChatMessage,
  targetLanguage: string | null
): boolean {
  if (!targetLanguage) return false;
  if (message.type !== 'text') return false;
  if (message.deleted_at) return false;
  if (message.status !== 'sent') return false;

  const content = message.content?.trim();
  return !!content && content.length > 0;
}

export function isTranslationStale(
  message: ChatMessage,
  translation: TranslationState
): boolean {
  if (!translation.createdAt) return false;
  if (!message.edited_at) return false;

  const edited = Date.parse(message.edited_at);
  const translated = Date.parse(translation.createdAt);

  return !Number.isNaN(edited) && !Number.isNaN(translated) && translated < edited;
}
