import { act, fireEvent, render } from '@testing-library/react-native';

import CallerWaitingUI from '@/features/calls/components/CallerWaitingUI';

jest.mock('@/components/ui/Avatar', () => {
  const { Text } = require('react-native');
  return function MockAvatar({ name, size }: { name: string; size: number }) {
    return <Text testID="avatar">{`Avatar:${name}:${size}`}</Text>;
  };
});

describe('CallerWaitingUI', () => {
  it('affiche le nom, le sous-titre et le bouton annuler', async () => {
    const { getByText, getByTestId } = await render(
      <CallerWaitingUI
        calleeName="Alice"
        calleeAvatar={null}
        statusText="Appel en attente de réponse…"
        onCancel={jest.fn()}
      />
    );

    expect(getByText('Alice')).toBeTruthy();
    expect(getByText('Appel en attente de réponse…')).toBeTruthy();
    expect(getByTestId('cancel-button')).toBeTruthy();
    expect(getByText('Annuler')).toBeTruthy();
  });

  it('affiche une photo de profil agrandie en plein écran', async () => {
    const { getByTestId } = await render(
      <CallerWaitingUI
        calleeName="Alice"
        calleeAvatar={null}
        statusText="Appel en attente de réponse…"
        onCancel={jest.fn()}
      />
    );

    const rendered = getByTestId('avatar').children[0] as string;
    const size = Number(rendered.split(':')[2]);
    expect(size).toBeGreaterThan(96);
  });

  it('appelle onCancel quand on tape le bouton rouge', async () => {
    const onCancel = jest.fn();
    const { getByTestId } = await render(
      <CallerWaitingUI
        calleeName="Alice"
        calleeAvatar={null}
        statusText="Appel en attente de réponse…"
        onCancel={onCancel}
      />
    );

    await act(async () => {
      fireEvent.press(getByTestId('cancel-button'));
    });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('désactive le bouton quand disabled est vrai', async () => {
    const onCancel = jest.fn();
    const { getByTestId } = await render(
      <CallerWaitingUI
        calleeName="Alice"
        calleeAvatar={null}
        statusText="Appel en attente de réponse…"
        onCancel={onCancel}
        disabled
      />
    );

    await act(async () => {
      fireEvent.press(getByTestId('cancel-button'));
    });
    expect(onCancel).not.toHaveBeenCalled();
  });
});
