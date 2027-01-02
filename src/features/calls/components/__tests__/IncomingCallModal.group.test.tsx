import IncomingCallModal from '@/features/calls/components/IncomingCallModal';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));

const mockGetGroupCallInvitationInfo = jest.fn();
const mockAcceptGroupCallInvitation = jest.fn();
const mockDeclineGroupCallInvitation = jest.fn();
const mockDismissNotificationsByCallId = jest.fn().mockResolvedValue(undefined);
const mockDismissFullScreenIncomingCall = jest.fn();
const mockLivekitConnect = jest.fn().mockResolvedValue(undefined);
const mockLivekitDisconnect = jest.fn().mockResolvedValue(undefined);

jest.mock('@/services/call.service', () => {
  const { CallError } = jest.requireActual('@/services/call.service');
  return {
    CallError,
    getCallWithParticipant: jest.fn(),
    updateCallStatus: jest.fn(),
    endCall: jest.fn(),
    getGroupCallInvitationInfo: (callId: string) =>
      mockGetGroupCallInvitationInfo(callId),
    acceptGroupCallInvitation: (callId: string) =>
      mockAcceptGroupCallInvitation(callId),
    declineGroupCallInvitation: (callId: string) =>
      mockDeclineGroupCallInvitation(callId),
  };
});

import { CallError } from '@/services/call.service';

jest.mock('@/lib/notifications', () => ({
  dismissNotificationsByCallId: (callId: string) =>
    mockDismissNotificationsByCallId(callId),
}));

jest.mock('@/lib/full-screen-call', () => ({
  dismissFullScreenIncomingCall: () => mockDismissFullScreenIncomingCall(),
}));

jest.mock('expo-audio', () => ({
  useAudioPlayer: jest.fn(() => ({
    play: jest.fn(),
    pause: jest.fn(),
    loop: false,
  })),
}));

jest.mock('@/features/calls/hooks/useLiveKitRoom', () => ({
  useLiveKitRoom: jest.fn(() => ({
    room: {
      remoteParticipants: new Map(),
      localParticipant: { getTrackPublication: jest.fn() },
    },
    connect: mockLivekitConnect,
    disconnect: mockLivekitDisconnect,
    toggleMute: jest.fn(),
    toggleSpeaker: jest.fn(),
    toggleCamera: jest.fn(),
    switchCamera: jest.fn(),
    connected: false,
    connecting: false,
    reconnecting: false,
    muted: false,
    speakerOn: false,
    cameraEnabled: false,
    error: '',
  })),
}));

jest.mock('@/features/calls/hooks/useCallStatus', () => ({
  useCallStatus: jest.fn(() => ({
    callStatus: 'ringing',
    hasAccepted: false,
    error: '',
  })),
}));

jest.mock('@/lib/supabase', () => ({
  supabase: {
    channel: jest.fn(() => ({
      on: jest.fn().mockReturnThis(),
      subscribe: jest.fn().mockReturnThis(),
    })),
    removeChannel: jest.fn().mockResolvedValue(undefined),
    auth: {
      getSession: jest.fn().mockResolvedValue({
        data: { session: { user: { id: 'user-1' } } },
        error: null,
      }),
    },
  },
}));

const baseGroupCall = {
  id: 'call-group-1',
  conversation_id: 'conv-group-1',
  caller_id: 'caller-1',
  callee_id: null,
  status: 'ringing',
  mode: 'audio' as const,
  type: 'group' as const,
  created_at: new Date().toISOString(),
};

describe('IncomingCallModal — appels de groupe', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetGroupCallInvitationInfo.mockResolvedValue({
      callerName: 'Alice',
      callerAvatar: null,
      groupName: 'Les potes',
      mode: 'audio',
    });
    mockAcceptGroupCallInvitation.mockResolvedValue(undefined);
    mockDeclineGroupCallInvitation.mockResolvedValue(undefined);
  });

  it('affiche le nom du groupe et le type audio', async () => {
    const { getByText } = await render(
      <IncomingCallModal call={baseGroupCall as any} onClose={jest.fn()} />
    );

    await waitFor(() => {
      expect(getByText('Les potes')).toBeTruthy();
    });
    expect(getByText('Group voice call — Alice')).toBeTruthy();
  });

  it('affiche le type vidéo de groupe', async () => {
    mockGetGroupCallInvitationInfo.mockResolvedValue({
      callerName: 'Alice',
      callerAvatar: null,
      groupName: 'Les potes',
      mode: 'video',
    });

    const { getByText, queryByTestId } = await render(
      <IncomingCallModal
        call={{ ...baseGroupCall, mode: 'video' } as any}
        onClose={jest.fn()}
      />
    );

    await waitFor(() => {
      expect(getByText('Les potes')).toBeTruthy();
    });
    expect(getByText('Group video call — Alice')).toBeTruthy();
    expect(queryByTestId('accept-without-camera-button')).toBeNull();
  });

  it('accepte un appel de groupe et navigue vers CallScreen', async () => {
    const onClose = jest.fn();
    const { getByTestId } = await render(
      <IncomingCallModal call={baseGroupCall as any} onClose={onClose} />
    );

    await waitFor(() => {
      expect(getByTestId('accept-button')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.press(getByTestId('accept-button'));
    });

    await waitFor(() => {
      expect(mockAcceptGroupCallInvitation).toHaveBeenCalledWith('call-group-1');
    });
    expect(mockDismissNotificationsByCallId).toHaveBeenCalledWith(
      'call-group-1'
    );
    expect(mockDismissFullScreenIncomingCall).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/(app)/call/[callId]',
      params: { callId: 'call-group-1', conversationId: 'conv-group-1' },
    });
    expect(mockLivekitConnect).not.toHaveBeenCalled();
  });

  it('refuse un appel de groupe', async () => {
    const onClose = jest.fn();
    const { getByTestId } = await render(
      <IncomingCallModal call={baseGroupCall as any} onClose={onClose} />
    );

    await waitFor(() => {
      expect(getByTestId('decline-button')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.press(getByTestId('decline-button'));
    });

    await waitFor(() => {
      expect(mockDeclineGroupCallInvitation).toHaveBeenCalledWith(
        'call-group-1'
      );
    });
    expect(mockDismissNotificationsByCallId).toHaveBeenCalledWith(
      'call-group-1'
    );
    expect(mockDismissFullScreenIncomingCall).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
    expect(mockLivekitDisconnect).not.toHaveBeenCalled();
  });

  it('affiche indisponible et ferme si accepter renvoie invitation_already_handled', async () => {
    mockAcceptGroupCallInvitation.mockRejectedValue(
      new CallError('invitation_already_handled', 'Invitation already handled.')
    );
    const onClose = jest.fn();
    const { getByTestId, getByText } = await render(
      <IncomingCallModal call={baseGroupCall as any} onClose={onClose} />
    );

    await waitFor(() => {
      expect(getByTestId('accept-button')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.press(getByTestId('accept-button'));
    });

    await waitFor(() => {
      expect(getByText("This call is no longer available.")).toBeTruthy();
    });

    await waitFor(
      () => {
        expect(onClose).toHaveBeenCalled();
      },
      { timeout: 3000 }
    );
  });

  it('affiche indisponible et ferme si refuser renvoie call_already_finished', async () => {
    mockDeclineGroupCallInvitation.mockRejectedValue(
      new CallError('call_already_finished', 'Call already finished.')
    );
    const onClose = jest.fn();
    const { getByTestId, getByText } = await render(
      <IncomingCallModal call={baseGroupCall as any} onClose={onClose} />
    );

    await waitFor(() => {
      expect(getByTestId('decline-button')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.press(getByTestId('decline-button'));
    });

    await waitFor(() => {
      expect(getByText("This call is no longer available.")).toBeTruthy();
    });

    await waitFor(
      () => {
        expect(onClose).toHaveBeenCalled();
      },
      { timeout: 3000 }
    );
  });

  it('affiche une erreur générique si accepter échoue pour une raison inconnue', async () => {
    mockAcceptGroupCallInvitation.mockRejectedValue(
      new CallError('network', 'Network error.')
    );
    const onClose = jest.fn();
    const { getByTestId, getByText } = await render(
      <IncomingCallModal call={baseGroupCall as any} onClose={onClose} />
    );

    await waitFor(() => {
      expect(getByTestId('accept-button')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.press(getByTestId('accept-button'));
    });

    await waitFor(() => {
      expect(getByText("Unable to accept the call.")).toBeTruthy();
    });
  });

  it('treats a legacy Error with a known message as unavailable', async () => {
    mockAcceptGroupCallInvitation.mockRejectedValue(
      new Error('forbidden')
    );
    const onClose = jest.fn();
    const { getByTestId, getByText } = await render(
      <IncomingCallModal call={baseGroupCall as any} onClose={onClose} />
    );

    await waitFor(() => {
      expect(getByTestId('accept-button')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.press(getByTestId('accept-button'));
    });

    await waitFor(() => {
      expect(getByText("This call is no longer available.")).toBeTruthy();
    });
  });
});
