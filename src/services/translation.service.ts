import { supabase } from '@/lib/supabase';

export type TranslationLanguage = 'fr' | 'en' | 'es';

export const TRANSLATION_LANGUAGES: TranslationLanguage[] = ['fr', 'en', 'es'];

export const LANGUAGE_LABELS: Record<TranslationLanguage, string> = {
  fr: 'French',
  en: 'English',
  es: 'Spanish',
};

export type TranslationResult = {
  translated_text: string;
  source_language: string;
  cached?: boolean;
};

export type MessageTranslation = {
  id: string;
  message_id: string;
  target_language: TranslationLanguage;
  source_language: string;
  translated_text: string;
  source_content_hash: string;
  provider: string;
  created_at: string;
};

export type ConversationTranslationSettings = {
  user_id: string;
  conversation_id: string;
  target_language: TranslationLanguage | null;
  created_at: string;
  updated_at: string;
};

const TRANSLATION_COLUMNS =
  'id, message_id, target_language, source_language, translated_text, source_content_hash, provider, created_at';

export function isTranslationLanguage(value: string): value is TranslationLanguage {
  return (TRANSLATION_LANGUAGES as string[]).includes(value);
}

export async function getCurrentUserId(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();

  if (error || !data.session) {
    throw new Error('Session expired. Sign in again.');
  }

  return data.session.user.id;
}

/** Récupère la langue cible choisie par l'utilisateur pour une conversation. */
export async function getConversationTranslationSettings(
  conversationId: string
): Promise<TranslationLanguage | null> {
  const userId = await getCurrentUserId();

  const { data, error } = await supabase
    .from('user_conversation_translation_settings')
    .select('target_language')
    .eq('user_id', userId)
    .eq('conversation_id', conversationId)
    .maybeSingle();

  if (error) throw new Error(error.message);

  const value = data?.target_language;
  if (typeof value === 'string' && isTranslationLanguage(value)) {
    return value;
  }

  return null;
}

/** Enregistre la langue cible choisie par l'utilisateur pour une conversation. */
export async function updateConversationTranslationSettings(
  conversationId: string,
  targetLanguage: TranslationLanguage | null
): Promise<ConversationTranslationSettings> {
  const userId = await getCurrentUserId();

  const { data, error } = await supabase
    .from('user_conversation_translation_settings')
    .upsert(
      {
        user_id: userId,
        conversation_id: conversationId,
        target_language: targetLanguage,
      },
      { onConflict: 'user_id,conversation_id' }
    )
    .select('user_id, conversation_id, target_language, created_at, updated_at')
    .single();

  if (error) throw new Error(error.message);

  return data as ConversationTranslationSettings;
}

/** Récupère les traductions déjà en cache pour un lot de messages. */
export async function getTranslationsForMessages(
  messageIds: string[],
  targetLanguage: TranslationLanguage
): Promise<MessageTranslation[]> {
  if (messageIds.length === 0) return [];

  const { data, error } = await supabase
    .from('message_translations')
    .select(TRANSLATION_COLUMNS)
    .in('message_id', messageIds)
    .eq('target_language', targetLanguage);

  if (error) throw new Error(error.message);

  return (data ?? []) as MessageTranslation[];
}

/** Demande la traduction d'un message à la Edge Function. */
export async function translateMessage(
  messageId: string,
  targetLanguage: TranslationLanguage
): Promise<TranslationResult> {
  const { data, error } = await supabase.functions.invoke('translate-message', {
    body: { message_id: messageId, target_language: targetLanguage },
  });

  if (error) {
    throw new Error(error.message || 'Unable to translate this message.');
  }

  const result = data as Partial<TranslationResult>;
  if (
    typeof result.translated_text !== 'string' ||
    typeof result.source_language !== 'string'
  ) {
    throw new Error('Invalid response from the translation server.');
  }

  return result as TranslationResult;
}
