import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getConversationTranslationSettings,
  updateConversationTranslationSettings,
  type TranslationLanguage,
} from '@/services/translation.service';

export type UseConversationTranslationSettingsResult = {
  targetLanguage: TranslationLanguage | null;
  loading: boolean;
  saving: boolean;
  error: string;
  setTargetLanguage: (language: TranslationLanguage | null) => Promise<void>;
};

export function useConversationTranslationSettings(
  conversationId: string | undefined
): UseConversationTranslationSettingsResult {
  const [targetLanguage, setTargetLanguageState] =
    useState<TranslationLanguage | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!conversationId) {
      // Le changement d'identifiant est un effet légitime de synchronisation
      // avec les paramètres de navigation.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTargetLanguageState(null);
      setLoading(false);
      return;
    }

    const conversationIdSafe = conversationId;
    let active = true;

    async function load() {
      setLoading(true);
      setError('');

      try {
        const value = await getConversationTranslationSettings(conversationIdSafe);
        if (!active || !mountedRef.current) return;
        setTargetLanguageState(value);
      } catch (e) {
        if (active && mountedRef.current) {
          setError(
            e instanceof Error
              ? e.message
              : 'Unable to load translation preferences.'
          );
        }
      } finally {
        if (active && mountedRef.current) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      active = false;
    };
  }, [conversationId]);

  const setTargetLanguage = useCallback(
    async (language: TranslationLanguage | null) => {
      if (!conversationId || saving) return;

      const previous = targetLanguage;
      setTargetLanguageState(language);
      setSaving(true);
      setError('');

      try {
        await updateConversationTranslationSettings(conversationId, language);
      } catch (e) {
        setTargetLanguageState(previous);
        setError(
          e instanceof Error
            ? e.message
            : 'Unable to save the target language.'
        );
      } finally {
        setSaving(false);
      }
    },
    [conversationId, saving, targetLanguage]
  );

  return {
    targetLanguage,
    loading,
    saving,
    error,
    setTargetLanguage,
  };
}
