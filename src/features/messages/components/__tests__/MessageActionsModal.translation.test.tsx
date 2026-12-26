import { fireEvent, render } from '@testing-library/react-native';

jest.mock('@expo/vector-icons', () => {
  const React = require('react');
  return {
    Ionicons: () => React.createElement(React.Fragment),
  };
});

import MessageActionsModal from '@/features/messages/components/MessageActionsModal';

type Target = import('@/features/messages/components/MessageActionsModal').ActionsTarget;

function makeTarget(overrides: Partial<Target> = {}): Target {
  return {
    id: 'msg-1',
    preview: 'Bonjour',
    canEdit: true,
    failed: false,
    canReply: true,
    canTranslate: true,
    ...overrides,
  };
}

const noop = () => undefined;

describe('MessageActionsModal — traduction', () => {
  it('affiche l’action Translate quand canTranslate est vrai', async () => {
    const { getByText } = await render(
      <MessageActionsModal
        target={makeTarget()}
        onEdit={noop}
        onDelete={noop}
        onReply={noop}
        onTranslate={noop}
        onClose={noop}
      />
    );

    expect(getByText('Translate')).toBeTruthy();
  });

  it('n’affiche pas l’action Translate quand canTranslate est faux', async () => {
    const { queryByText } = await render(
      <MessageActionsModal
        target={makeTarget({ canTranslate: false })}
        onEdit={noop}
        onDelete={noop}
        onReply={noop}
        onTranslate={noop}
        onClose={noop}
      />
    );

    expect(queryByText('Translate')).toBeNull();
  });

  it('appelle onTranslate au clic sur Translate', async () => {
    const onTranslate = jest.fn();

    const { getByText } = await render(
      <MessageActionsModal
        target={makeTarget()}
        onEdit={noop}
        onDelete={noop}
        onReply={noop}
        onTranslate={onTranslate}
        onClose={noop}
      />
    );

    fireEvent.press(getByText('Translate'));

    expect(onTranslate).toHaveBeenCalled();
  });
});
