import { fireEvent, render } from '@testing-library/react-native';

jest.mock('@/services/message.service', () => ({
  EDIT_WINDOW_MINUTES: 15,
}));

jest.mock('@/services/receipt.service', () => ({}));

import ChatMessageBubble from '@/features/messages/components/ChatMessageBubble';
import type { ChatMessage } from '@/features/messages/types/chat-message';
import type { TranslationState } from '@/features/messages/utils/translation.utils';

const MY_ID = 'user-me';
const MSG_ID = 'msg-1';

function makeMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: MSG_ID,
    conversation_id: 'conv-1',
    sender_id: MY_ID,
    type: 'text',
    content: 'Hello world',
    media_path: null,
    file_name: null,
    file_size: null,
    audio_duration_ms: null,
    audio_waveform: null,
    reply_to_id: null,
    call_id: null,
    created_at: new Date().toISOString(),
    edited_at: null,
    deleted_at: null,
    status: 'sent',
    ...overrides,
  };
}

function makeTranslation(
  overrides: Partial<TranslationState> = {}
): TranslationState {
  return {
    messageId: MSG_ID,
    translatedText: 'Bonjour le monde',
    sourceLanguage: 'en',
    loading: false,
    error: false,
    visible: true,
    createdAt: '2026-12-25T12:00:00Z',
    ...overrides,
  };
}

const noop = () => undefined;

describe('ChatMessageBubble — traduction', () => {
  it('affiche la traduction sous le texte original', async () => {
    const { getByText } = await render(
      <ChatMessageBubble
        message={makeMessage()}
        myId={MY_ID}
        receipts={null}
        onActions={noop}
        onOpenImage={noop}
        onRetry={noop}
        translation={makeTranslation()}
        targetLanguage="fr"
      />
    );

    expect(getByText('Hello world')).toBeTruthy();
    expect(getByText('Bonjour le monde')).toBeTruthy();
    expect(getByText('FRENCH')).toBeTruthy();
  });

  it('affiche un indicateur de chargement pendant la traduction', async () => {
    const { getByText, queryByText } = await render(
      <ChatMessageBubble
        message={makeMessage()}
        myId={MY_ID}
        receipts={null}
        onActions={noop}
        onOpenImage={noop}
        onRetry={noop}
        translation={makeTranslation({ loading: true, translatedText: null })}
        targetLanguage="fr"
      />
    );

    expect(getByText('Translating…')).toBeTruthy();
    expect(queryByText('Bonjour le monde')).toBeNull();
  });

  it('affiche une action de réessayer en cas d’erreur', async () => {
    const onRetryTranslation = jest.fn();

    const { getByText } = await render(
      <ChatMessageBubble
        message={makeMessage()}
        myId={MY_ID}
        receipts={null}
        onActions={noop}
        onOpenImage={noop}
        onRetry={noop}
        translation={makeTranslation({ error: true, translatedText: null })}
        targetLanguage="fr"
        onRetryTranslation={onRetryTranslation}
      />
    );

    fireEvent.press(getByText(/Try again/));

    expect(onRetryTranslation).toHaveBeenCalled();
  });

  it('appelle onToggle au clic sur Masquer', async () => {
    const onToggle = jest.fn();

    const { getByText } = await render(
      <ChatMessageBubble
        message={makeMessage()}
        myId={MY_ID}
        receipts={null}
        onActions={noop}
        onOpenImage={noop}
        onRetry={noop}
        translation={makeTranslation()}
        targetLanguage="fr"
        onToggleTranslation={onToggle}
      />
    );

    fireEvent.press(getByText('Hide'));

    expect(onToggle).toHaveBeenCalled();
  });

  it('affiche le bouton Afficher quand la traduction est masquée', async () => {
    const { queryByText } = await render(
      <ChatMessageBubble
        message={makeMessage()}
        myId={MY_ID}
        receipts={null}
        onActions={noop}
        onOpenImage={noop}
        onRetry={noop}
        translation={makeTranslation({ visible: false })}
        targetLanguage="fr"
      />
    );

    expect(queryByText('Bonjour le monde')).toBeNull();
    expect(queryByText('Show')).toBeTruthy();
  });

  it('ne rend pas de bloc de traduction pour un message image', async () => {
    const { queryByText } = await render(
      <ChatMessageBubble
        message={makeMessage({
          type: 'image',
          content: null,
          media_path: 'conv-1/user-me/img.jpg',
        })}
        myId={MY_ID}
        receipts={null}
        onActions={noop}
        onOpenImage={noop}
        onRetry={noop}
        translation={makeTranslation()}
        targetLanguage="fr"
      />
    );

    expect(queryByText('Bonjour le monde')).toBeNull();
    expect(queryByText('FRENCH')).toBeNull();
  });

  it('ne rend pas de bloc de traduction si la langue cible est invalide', async () => {
    const { queryByText } = await render(
      <ChatMessageBubble
        message={makeMessage()}
        myId={MY_ID}
        receipts={null}
        onActions={noop}
        onOpenImage={noop}
        onRetry={noop}
        translation={makeTranslation()}
        targetLanguage="de"
      />
    );

    expect(queryByText('Bonjour le monde')).toBeNull();
  });
});
