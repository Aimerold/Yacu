import {
  canTranslateMessage,
  initialTranslationState,
  isTranslationStale,
} from '@/features/messages/utils/translation.utils';
import type { ChatMessage } from '@/features/messages/types/chat-message';

function makeMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'msg-1',
    conversation_id: 'conv-1',
    sender_id: 'user-me',
    type: 'text',
    content: 'Hello',
    media_path: null,
    file_name: null,
    file_size: null,
    audio_duration_ms: null,
    audio_waveform: null,
    reply_to_id: null,
    call_id: null,
    created_at: '2026-12-25T12:00:00Z',
    edited_at: null,
    deleted_at: null,
    status: 'sent',
    ...overrides,
  };
}

describe('translation.utils', () => {
  describe('canTranslateMessage', () => {
    it('autorise un message texte envoyé non supprimé avec une langue cible', () => {
      expect(canTranslateMessage(makeMessage(), 'fr')).toBe(true);
    });

    it('refuse sans langue cible', () => {
      expect(canTranslateMessage(makeMessage(), null)).toBe(false);
    });

    it('refuse un message supprimé', () => {
      expect(
        canTranslateMessage(
          makeMessage({ deleted_at: '2026-12-25T13:00:00Z' }),
          'fr'
        )
      ).toBe(false);
    });

    it('refuse un message non envoyé', () => {
      expect(canTranslateMessage(makeMessage({ status: 'pending' }), 'fr')).toBe(
        false
      );
    });

    it('refuse les messages non texte', () => {
      expect(canTranslateMessage(makeMessage({ type: 'image' }), 'fr')).toBe(
        false
      );
      expect(canTranslateMessage(makeMessage({ type: 'audio' }), 'fr')).toBe(
        false
      );
      expect(canTranslateMessage(makeMessage({ type: 'call_log' }), 'fr')).toBe(
        false
      );
    });

    it('refuse un message texte vide', () => {
      expect(
        canTranslateMessage(makeMessage({ content: '   ' }), 'fr')
      ).toBe(false);
    });
  });

  describe('isTranslationStale', () => {
    it('retourne true si le message a été édité après la traduction', () => {
      const message = makeMessage({
        edited_at: '2026-12-25T14:00:00Z',
      });

      const state = initialTranslationState('msg-1');
      state.createdAt = '2026-12-25T13:00:00Z';

      expect(isTranslationStale(message, state)).toBe(true);
    });

    it('retourne false si le message n’a pas été édité', () => {
      const message = makeMessage();
      const state = initialTranslationState('msg-1');
      state.createdAt = '2026-12-25T13:00:00Z';

      expect(isTranslationStale(message, state)).toBe(false);
    });
  });
});
