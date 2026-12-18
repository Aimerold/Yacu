import { act, fireEvent, render } from '@testing-library/react-native';

import IncomingCallUI from '@/features/calls/components/IncomingCallUI';

jest.mock('@/components/ui/Avatar', () => {
  const { Text } = require('react-native');
  return function MockAvatar({ name, size }: { name: string; size: number }) {
    return <Text testID="avatar">{`Avatar:${name}:${size}`}</Text>;
  };
});

describe('IncomingCallUI', () => {
  it('affiche le nom, le sous-titre et les deux boutons', async () => {
    const { getByText, getByTestId } = await render(
      <IncomingCallUI
        callerName="Alice"
        callerAvatar={null}
        onAccept={jest.fn()}
        onDecline={jest.fn()}
      />
    );

    expect(getByText('Alice')).toBeTruthy();
    expect(getByText('Appel audio entrant')).toBeTruthy();
    expect(getByTestId('accept-button')).toBeTruthy();
    expect(getByTestId('decline-button')).toBeTruthy();
  });

  it('affiche une photo de profil agrandie en plein ecran', async () => {
    const { getByTestId } = await render(
      <IncomingCallUI
        callerName="Alice"
        callerAvatar={null}
        onAccept={jest.fn()}
        onDecline={jest.fn()}
      />
    );

    const rendered = getByTestId('avatar').children[0] as string;
    const size = Number(rendered.split(':')[2]);
    expect(size).toBeGreaterThan(96);
  });

  it('affiche les libelles Refuser et Accepter', async () => {
    const { getByText } = await render(
      <IncomingCallUI
        callerName="Alice"
        callerAvatar={null}
        onAccept={jest.fn()}
        onDecline={jest.fn()}
      />
    );

    expect(getByText('Refuser')).toBeTruthy();
    expect(getByText('Accepter')).toBeTruthy();
  });

  it('appelle onAccept quand on tape le bouton vert', async () => {
    const onAccept = jest.fn();
    const { getByTestId } = await render(
      <IncomingCallUI
        callerName="Alice"
        callerAvatar={null}
        onAccept={onAccept}
        onDecline={jest.fn()}
      />
    );

    await act(async () => {
      fireEvent.press(getByTestId('accept-button'));
    });
    expect(onAccept).toHaveBeenCalledTimes(1);
  });

  it('appelle onDecline quand on tape le bouton rouge', async () => {
    const onDecline = jest.fn();
    const { getByTestId } = await render(
      <IncomingCallUI
        callerName="Alice"
        callerAvatar={null}
        onAccept={jest.fn()}
        onDecline={onDecline}
      />
    );

    await act(async () => {
      fireEvent.press(getByTestId('decline-button'));
    });
    expect(onDecline).toHaveBeenCalledTimes(1);
  });

  it('desactive les boutons quand disabled est vrai', async () => {
    const onAccept = jest.fn();
    const onDecline = jest.fn();
    const { getByTestId } = await render(
      <IncomingCallUI
        callerName="Alice"
        callerAvatar={null}
        onAccept={onAccept}
        onDecline={onDecline}
        disabled
      />
    );

    await act(async () => {
      fireEvent.press(getByTestId('accept-button'));
      fireEvent.press(getByTestId('decline-button'));
    });
    expect(onAccept).not.toHaveBeenCalled();
    expect(onDecline).not.toHaveBeenCalled();
  });

  it('affiche un message d erreur quand fourni', async () => {
    const { getByText } = await render(
      <IncomingCallUI
        callerName="Alice"
        callerAvatar={null}
        onAccept={jest.fn()}
        onDecline={jest.fn()}
        error="Appel indisponible"
      />
    );

    expect(getByText('Appel indisponible')).toBeTruthy();
  });
});
