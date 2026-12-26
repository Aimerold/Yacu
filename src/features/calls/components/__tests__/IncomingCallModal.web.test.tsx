import IncomingCallModal from '@/features/calls/components/IncomingCallModal.web';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

jest.mock('@livekit/react-native', () => {
  throw new Error('@livekit/react-native should not be loaded on web');
});

jest.mock('@livekit/react-native-webrtc', () => {
  throw new Error('@livekit/react-native-webrtc should not be loaded on web');
});

describe('IncomingCallModal.web', () => {
  const baseCall = {
    id: 'call-web-1',
    conversation_id: 'conv-web-1',
    caller_id: 'caller-web',
    callee_id: 'user-web',
    status: 'ringing',
    mode: 'audio',
    type: 'private',
    created_at: new Date().toISOString(),
  };

  it('does not load any native module and shows a web-only fallback', async () => {
    const { getByText, getByTestId } = await render(
      <IncomingCallModal call={baseCall as any} onClose={jest.fn()} />
    );

    expect(getByText('Calls are not supported on the web')).toBeTruthy();
    expect(
      getByText(/Audio and video calls are only available in the Yacu mobile/)
    ).toBeTruthy();
    expect(getByTestId('incoming-call-web-close')).toBeTruthy();
  });

  it('calls onClose when the close button is pressed', async () => {
    const onClose = jest.fn();
    const { getByTestId } = await render(
      <IncomingCallModal call={baseCall as any} onClose={onClose} />
    );

    fireEvent.press(getByTestId('incoming-call-web-close'));

    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
    });
  });

  it('renders nothing when there is no call', async () => {
    const { toJSON } = await render(
      <IncomingCallModal call={null} onClose={jest.fn()} />
    );

    expect(toJSON()).toBeNull();
  });
});
