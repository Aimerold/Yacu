import {
  getConversationTranslationSettings,
  getTranslationsForMessages,
  translateMessage,
  updateConversationTranslationSettings,
} from '@/services/translation.service';

const mockChain: Record<string, jest.Mock> = {
  select: jest.fn(() => mockChain),
  eq: jest.fn(() => mockChain),
  in: jest.fn(() => mockChain),
  upsert: jest.fn(() => mockChain),
  maybeSingle: jest.fn(),
  single: jest.fn(),
};

jest.mock('@/lib/supabase', () => ({
  supabase: {
    from: jest.fn(() => mockChain),
    functions: { invoke: jest.fn() },
    auth: { getSession: jest.fn() },
  },
}));

const { supabase } = jest.requireMock('@/lib/supabase') as {
  supabase: {
    from: jest.Mock;
    functions: { invoke: jest.Mock };
    auth: { getSession: jest.Mock };
  };
};

const USER_ID = 'aaaaaaaa-1111-1111-1111-111111111111';
const CONV_ID = 'bbbbbbbb-2222-2222-2222-222222222222';
const MSG_ID = 'cccccccc-3333-3333-3333-333333333333';

describe('translation.service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    supabase.auth.getSession.mockResolvedValue({
      data: { session: { user: { id: USER_ID } } },
      error: null,
    });
  });

  describe('getConversationTranslationSettings', () => {
    it('retourne la langue cible enregistrée', async () => {
      mockChain.maybeSingle.mockResolvedValueOnce({
        data: { target_language: 'en' },
        error: null,
      });

      const result = await getConversationTranslationSettings(CONV_ID);

      expect(supabase.from).toHaveBeenCalledWith(
        'user_conversation_translation_settings'
      );
      expect(mockChain.select).toHaveBeenCalledWith('target_language');
      expect(mockChain.eq).toHaveBeenCalledWith('user_id', USER_ID);
      expect(mockChain.eq).toHaveBeenCalledWith('conversation_id', CONV_ID);
      expect(result).toBe('en');
    });

    it('retourne null si aucune préférence', async () => {
      mockChain.maybeSingle.mockResolvedValueOnce({ data: null, error: null });

      const result = await getConversationTranslationSettings(CONV_ID);

      expect(result).toBeNull();
    });

    it('retourne null si la langue est invalide', async () => {
      mockChain.maybeSingle.mockResolvedValueOnce({
        data: { target_language: 'de' },
        error: null,
      });

      const result = await getConversationTranslationSettings(CONV_ID);

      expect(result).toBeNull();
    });
  });

  describe('updateConversationTranslationSettings', () => {
    it('upsert les préférences avec le bon conflit', async () => {
      const saved = {
        user_id: USER_ID,
        conversation_id: CONV_ID,
        target_language: 'es',
        created_at: '2026-12-25T12:00:00Z',
        updated_at: '2026-12-25T12:00:00Z',
      };
      mockChain.single.mockResolvedValueOnce({ data: saved, error: null });

      const result = await updateConversationTranslationSettings(CONV_ID, 'es');

      expect(mockChain.upsert).toHaveBeenCalledWith(
        {
          user_id: USER_ID,
          conversation_id: CONV_ID,
          target_language: 'es',
        },
        { onConflict: 'user_id,conversation_id' }
      );
      expect(mockChain.select).toHaveBeenCalledWith(
        'user_id, conversation_id, target_language, created_at, updated_at'
      );
      expect(result).toEqual(saved);
    });
  });

  describe('getTranslationsForMessages', () => {
    it('récupère les traductions filtrées par messages et langue', async () => {
      const rows = [
        {
          id: 't1',
          message_id: MSG_ID,
          target_language: 'fr',
          source_language: 'en',
          translated_text: 'Bonjour',
          source_content_hash: 'abc',
          provider: 'google_nmt',
          created_at: '2026-12-25T12:00:00Z',
        },
      ];
      mockChain.eq.mockResolvedValueOnce({ data: rows, error: null });

      const result = await getTranslationsForMessages([MSG_ID], 'fr');

      expect(mockChain.in).toHaveBeenCalledWith('message_id', [MSG_ID]);
      expect(mockChain.eq).toHaveBeenCalledWith('target_language', 'fr');
      expect(result).toEqual(rows);
    });

    it('retourne un tableau vide si aucun identifiant', async () => {
      const result = await getTranslationsForMessages([], 'fr');
      expect(result).toEqual([]);
      expect(supabase.from).not.toHaveBeenCalled();
    });
  });

  describe('translateMessage', () => {
    it('appelle la Edge Function translate-message', async () => {
      supabase.functions.invoke.mockResolvedValueOnce({
        data: {
          translated_text: 'Bonjour',
          source_language: 'en',
          cached: true,
        },
        error: null,
      });

      const result = await translateMessage(MSG_ID, 'fr');

      expect(supabase.functions.invoke).toHaveBeenCalledWith('translate-message', {
        body: { message_id: MSG_ID, target_language: 'fr' },
      });
      expect(result).toEqual({
        translated_text: 'Bonjour',
        source_language: 'en',
        cached: true,
      });
    });

    it('propage une erreur Supabase', async () => {
      supabase.functions.invoke.mockResolvedValueOnce({
        data: null,
        error: { message: 'translation_failed' },
      });

      await expect(translateMessage(MSG_ID, 'fr')).rejects.toThrow(
        'translation_failed'
      );
    });

    it('rejette une réponse invalide', async () => {
      supabase.functions.invoke.mockResolvedValueOnce({
        data: { translated_text: 'x' },
        error: null,
      });

      await expect(translateMessage(MSG_ID, 'fr')).rejects.toThrow(
        'Invalid response from the translation server.'
      );
    });
  });
});
