import CallWebFallback from '@/app/(app)/call/[callId].web';
import { render } from '@testing-library/react-native';

jest.mock('@livekit/react-native', () => {
  throw new Error('@livekit/react-native should not be loaded on web');
});

jest.mock('@livekit/react-native-webrtc', () => {
  throw new Error('@livekit/react-native-webrtc should not be loaded on web');
});

describe('CallScreen [callId].web', () => {
  it('does not load any native module and renders the web fallback', async () => {
    const { getByTestId, getByText } = await render(<CallWebFallback />);

    expect(getByTestId('call-web-fallback')).toBeTruthy();
    expect(getByText('Yacu Calls')).toBeTruthy();
    expect(
      getByText(/Audio and video calls are available in the Yacu mobile/)
    ).toBeTruthy();
  });
});
