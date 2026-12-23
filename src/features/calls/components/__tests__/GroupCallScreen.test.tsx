import GroupCallScreen from '@/features/calls/components/GroupCallScreen';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

const mockBack = jest.fn();
const mockReplace = jest.fn();
const mockCanGoBack = jest.fn().mockReturnValue(true);

jest.mock('expo-router', () => ({
  useRouter: () => ({
    back: mockBack,
    replace: mockReplace,
    canGoBack: mockCanGoBack,
  }),
}));

const mockConnect = jest.fn().mockResolvedValue(undefined);
const mockDisconnect = jest.fn().mockResolvedValue(undefined);
const mockToggleMute = jest.fn();
const mockToggleSpeaker = jest.fn();

let mockRoomState = 'connected';
const mockRoom = {
  get state() {
    return mockRoomState;
  },
};

let mockLiveKitReturn = {
  connect: mockConnect,
  disconnect: mockDisconnect,
  toggleMute: mockToggleMute,
  toggleSpeaker: mockToggleSpeaker,
  connected: false,
  connecting: false,
  reconnecting: false,
  muted: false,
  speakerOn: false,
  error: '',
  room: mockRoom,
};

jest.mock('@/features/calls/hooks/useLiveKitRoom', () => ({
  useLiveKitRoom: jest.fn(() => mockLiveKitReturn),
}));

let mockParticipants: ReturnType<
  typeof import('@/features/calls/hooks/useGroupCallParticipants').useGroupCallParticipants
>['participants'] = [];
let mockReloadParticipants = jest.fn().mockResolvedValue(undefined);
let mockLoaded = true;
let mockParticipantsLoading = false;
let mockParticipantsError = '';

jest.mock('@/features/calls/hooks/useGroupCallParticipants', () => ({
  useGroupCallParticipants: jest.fn(() => ({
    participants: mockParticipants,
    reload: mockReloadParticipants,
    get loading() {
      return mockParticipantsLoading;
    },
    get loaded() {
      return mockLoaded;
    },
    get error() {
      return mockParticipantsError;
    },
  })),
}));

let mockCallStatusReturn: {
  callStatus: string;
  hasAccepted: boolean;
  error: string;
} = {
  callStatus: 'ringing',
  hasAccepted: false,
  error: '',
};

jest.mock('@/features/calls/hooks/useCallStatus', () => ({
  useCallStatus: jest.fn(() => mockCallStatusReturn),
}));

const mockAcceptGroupCallInvitation = jest.fn().mockResolvedValue(undefined);
const mockDeclineGroupCallInvitation = jest.fn().mockResolvedValue(undefined);
const mockJoinGroupCall = jest.fn().mockResolvedValue(undefined);
const mockLeaveGroupCall = jest.fn().mockResolvedValue(undefined);
const mockEndGroupCall = jest.fn().mockResolvedValue(undefined);
const mockGetCallById = jest.fn();

jest.mock('@/services/call.service', () => ({
  acceptGroupCallInvitation: (callId: string) =>
    mockAcceptGroupCallInvitation(callId),
  declineGroupCallInvitation: (callId: string) =>
    mockDeclineGroupCallInvitation(callId),
  joinGroupCall: (callId: string) => mockJoinGroupCall(callId),
  leaveGroupCall: (callId: string) => mockLeaveGroupCall(callId),
  endGroupCall: (callId: string, reason: string) =>
    mockEndGroupCall(callId, reason),
  getCallById: (callId: string) => mockGetCallById(callId),
}));

jest.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: jest.fn().mockResolvedValue({
        data: { session: { user: { id: 'user-1' } } },
        error: null,
      }),
    },
    from: jest.fn(() => ({
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      maybeSingle: jest.fn().mockResolvedValue({ data: { name: 'Les potes' }, error: null }),
    })),
  },
}));

jest.mock('@/lib/active-call', () => ({
  setActiveCallId: jest.fn(),
}));

jest.mock('@/lib/full-screen-call', () => ({
  dismissFullScreenIncomingCall: jest.fn(),
}));

jest.mock('@/lib/notifications', () => ({
  dismissNotificationsByCallId: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('@/components/ui/Avatar', () => {
  const { Text } = require('react-native');
  return function MockAvatar({ name }: { name: string }) {
    return <Text testID="avatar">{`Avatar:${name}`}</Text>;
  };
});

const mockedAlert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);

const baseCall = {
  id: 'call-group-1',
  conversation_id: 'conv-group-1',
  caller_id: 'user-1',
  callee_id: null,
  status: 'ringing' as const,
  end_reason: null,
  type: 'group' as const,
  mode: 'audio' as const,
  created_at: new Date().toISOString(),
  started_at: null,
  ended_at: null,
};

function participant(
  userId: string,
  status: import('@/services/call.service').CallParticipantStatus,
  role: 'organizer' | 'participant' = 'participant',
  name = 'User'
) {
  return {
    userId,
    role,
    status,
    name,
    avatarUrl: null,
  };
}

describe('GroupCallScreen', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockJoinGroupCall.mockResolvedValue(undefined);
    mockParticipants = [participant('user-1', 'invited', 'organizer', 'Alice')];
    mockReloadParticipants = jest.fn().mockResolvedValue(undefined);
    mockLoaded = true;
    mockParticipantsLoading = false;
    mockParticipantsError = '';
    mockCallStatusReturn = { callStatus: 'ringing', hasAccepted: false, error: '' };
    mockRoomState = 'connected';
    mockLiveKitReturn = {
      connect: mockConnect,
      disconnect: mockDisconnect,
      toggleMute: mockToggleMute,
      toggleSpeaker: mockToggleSpeaker,
      connected: false,
      connecting: false,
      reconnecting: false,
      muted: false,
      speakerOn: false,
      error: '',
      room: mockRoom,
    };
    mockGetCallById.mockResolvedValue(baseCall);
  });

  it('affiche IncomingCallUI pour une invitation', async () => {
    const { getByText, getByTestId } = await render(
      <GroupCallScreen callId="call-group-1" conversationId="conv-group-1" />
    );

    await waitFor(() => {
      expect(getByText('Les potes')).toBeTruthy();
    });
    expect(getByText('Appel audio de groupe')).toBeTruthy();
    expect(getByTestId('accept-button')).toBeTruthy();
    expect(getByTestId('decline-button')).toBeTruthy();
  });

  it('accepte l invitation puis rejoint l appel', async () => {
    const { getByTestId, rerender } = await render(
      <GroupCallScreen callId="call-group-1" conversationId="conv-group-1" />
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

    mockParticipants = [participant('user-1', 'accepted', 'organizer', 'Alice')];
    rerender(
      <GroupCallScreen callId="call-group-1" conversationId="conv-group-1" />
    );

    await waitFor(() => {
      expect(mockJoinGroupCall).toHaveBeenCalledWith('call-group-1');
    });
    await waitFor(() => {
      expect(mockConnect).toHaveBeenCalled();
    });
  });

  it('refuse l invitation', async () => {
    const { getByTestId } = await render(
      <GroupCallScreen callId="call-group-1" conversationId="conv-group-1" />
    );

    await waitFor(() => {
      expect(getByTestId('decline-button')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.press(getByTestId('decline-button'));
    });

    await waitFor(() => {
      expect(mockDeclineGroupCallInvitation).toHaveBeenCalledWith('call-group-1');
    });
    await waitFor(() => {
      expect(mockBack).toHaveBeenCalled();
    });
  });

  it('rejoint directement si le statut est joining', async () => {
    mockParticipants = [participant('user-1', 'joining', 'organizer', 'Alice')];

    await render(
      <GroupCallScreen callId="call-group-1" conversationId="conv-group-1" />
    );

    await waitFor(() => {
      expect(mockConnect).toHaveBeenCalled();
    });
    expect(mockJoinGroupCall).not.toHaveBeenCalled();
  });

  it('rejoint directement si le statut est joined', async () => {
    mockParticipants = [participant('user-1', 'joined', 'organizer', 'Alice')];

    await render(
      <GroupCallScreen callId="call-group-1" conversationId="conv-group-1" />
    );

    await waitFor(() => {
      expect(mockConnect).toHaveBeenCalled();
    });
    expect(mockJoinGroupCall).not.toHaveBeenCalled();
  });

  it('sort si le statut est left', async () => {
    mockParticipants = [participant('user-1', 'left', 'organizer', 'Alice')];

    const { getByText } = await render(
      <GroupCallScreen callId="call-group-1" conversationId="conv-group-1" />
    );

    await waitFor(() => {
      expect(getByText('Tu as quitté l\'appel.')).toBeTruthy();
    });

    await waitFor(
      () => {
        expect(mockBack).toHaveBeenCalled();
      },
      { timeout: 3000 }
    );
  });

  it('sort si le statut est declined', async () => {
    mockParticipants = [participant('user-1', 'declined', 'organizer', 'Alice')];

    const { getByText } = await render(
      <GroupCallScreen callId="call-group-1" conversationId="conv-group-1" />
    );

    await waitFor(() => {
      expect(getByText('Tu as refusé l\'appel.')).toBeTruthy();
    });
  });

  it('sort si le statut est missed', async () => {
    mockParticipants = [participant('user-1', 'missed', 'organizer', 'Alice')];

    const { getByText } = await render(
      <GroupCallScreen callId="call-group-1" conversationId="conv-group-1" />
    );

    await waitFor(() => {
      expect(getByText('Appel sans réponse.')).toBeTruthy();
    });
  });

  it('sort quand l appel devient terminal', async () => {
    mockParticipants = [participant('user-1', 'joined', 'organizer', 'Alice')];
    mockCallStatusReturn = { callStatus: 'ended', hasAccepted: true, error: '' };

    await render(
      <GroupCallScreen callId="call-group-1" conversationId="conv-group-1" />
    );

    await waitFor(
      () => {
        expect(mockBack).toHaveBeenCalled();
      },
      { timeout: 3000 }
    );
  });

  it('n appelle pas joinGroupCall deux fois', async () => {
    mockParticipants = [participant('user-1', 'accepted', 'organizer', 'Alice')];

    await render(
      <GroupCallScreen callId="call-group-1" conversationId="conv-group-1" />
    );

    await waitFor(() => {
      expect(mockJoinGroupCall).toHaveBeenCalledTimes(1);
    });
  });

  it('sort en cas d echec de joinGroupCall', async () => {
    mockParticipants = [participant('user-1', 'accepted', 'organizer', 'Alice')];
    mockJoinGroupCall.mockRejectedValue(new Error('network'));

    const { getByText } = await render(
      <GroupCallScreen callId="call-group-1" conversationId="conv-group-1" />
    );

    await waitFor(() => {
      expect(getByText('network')).toBeTruthy();
    });

    await waitFor(
      () => {
        expect(mockBack).toHaveBeenCalled();
      },
      { timeout: 3000 }
    );
  });

  it('raccroche : membre quitte l appel', async () => {
    mockParticipants = [participant('user-1', 'joined', 'participant', 'Alice')];

    const { getByTestId } = await render(
      <GroupCallScreen callId="call-group-1" conversationId="conv-group-1" />
    );

    await waitFor(() => {
      expect(getByTestId('end-button')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.press(getByTestId('end-button'));
    });

    await waitFor(() => {
      expect(mockLeaveGroupCall).toHaveBeenCalledWith('call-group-1');
    });
    expect(mockEndGroupCall).not.toHaveBeenCalled();
  });

  it('raccroche : organisateur voit les deux options', async () => {
    mockParticipants = [participant('user-1', 'joined', 'organizer', 'Alice')];

    const { getByTestId } = await render(
      <GroupCallScreen callId="call-group-1" conversationId="conv-group-1" />
    );

    await waitFor(() => {
      expect(getByTestId('end-button')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.press(getByTestId('end-button'));
    });

    expect(mockedAlert).toHaveBeenCalledWith(
      'Quitter l\'appel',
      'Que veux-tu faire ?',
      expect.arrayContaining([
        expect.objectContaining({ text: 'Annuler' }),
        expect.objectContaining({ text: 'Quitter l\'appel' }),
        expect.objectContaining({ text: 'Terminer pour tous' }),
      ]),
      { cancelable: true }
    );
  });

  it('raccroche : organisateur termine pour tous', async () => {
    mockParticipants = [participant('user-1', 'joined', 'organizer', 'Alice')];
    mockedAlert.mockImplementation(
      (
        _title: string | null | undefined,
        _message: string | null | undefined,
        buttons
      ) => {
        if (!buttons) return;
        const terminateButton = buttons.find(
          (b: { text?: string }) => b.text === 'Terminer pour tous'
        );
        if (terminateButton?.onPress) {
          terminateButton.onPress();
        }
      }
    );

    const { getByTestId } = await render(
      <GroupCallScreen callId="call-group-1" conversationId="conv-group-1" />
    );

    await waitFor(() => {
      expect(getByTestId('end-button')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.press(getByTestId('end-button'));
    });

    await waitFor(() => {
      expect(mockEndGroupCall).toHaveBeenCalledWith('call-group-1', 'hangup');
    });
  });

  it('affiche la liste des participants', async () => {
    mockParticipants = [
      participant('user-1', 'joined', 'organizer', 'Alice'),
      participant('user-2', 'invited', 'participant', 'Bob'),
    ];

    const { getByText } = await render(
      <GroupCallScreen callId="call-group-1" conversationId="conv-group-1" />
    );

    await waitFor(() => {
      expect(getByText('Alice')).toBeTruthy();
    });
    expect(getByText('Bob')).toBeTruthy();
    expect(getByText('Dans l\'appel')).toBeTruthy();
    expect(getByText('Sonne…')).toBeTruthy();
  });

  it('affiche une erreur et sort en cas d\'échec du premier chargement des participants', async () => {
    mockLoaded = false;
    mockParticipantsLoading = false;
    mockParticipantsError = 'network';

    const { getByText, queryByText } = await render(
      <GroupCallScreen callId="call-group-1" conversationId="conv-group-1" />
    );

    await waitFor(() => {
      expect(getByText("Impossible de charger l'appel.")).toBeTruthy();
    });
    expect(queryByText("Tu ne participes pas à cet appel.")).toBeNull();

    await waitFor(
      () => {
        expect(mockBack).toHaveBeenCalled();
      },
      { timeout: 3000 }
    );
  });

  it('n\'affiche rien en cas d\'erreur de rechargement après un premier chargement réussi', async () => {
    mockParticipants = [participant('user-1', 'joined', 'organizer', 'Alice')];
    mockLoaded = true;
    mockParticipantsError = '';

    const { getByText, queryByText, rerender } = await render(
      <GroupCallScreen callId="call-group-1" conversationId="conv-group-1" />
    );

    await waitFor(() => {
      expect(getByText('Alice')).toBeTruthy();
    });

    mockParticipantsError = 'network';
    rerender(
      <GroupCallScreen callId="call-group-1" conversationId="conv-group-1" />
    );

    expect(queryByText("Impossible de charger l'appel.")).toBeNull();
    expect(getByText('Alice')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('affiche le chargement tant que les participants ne sont pas chargés', async () => {
    mockLoaded = false;
    mockParticipantsLoading = true;
    mockParticipants = [];

    const { getByTestId } = await render(
      <GroupCallScreen callId="call-group-1" conversationId="conv-group-1" />
    );

    await waitFor(() => {
      expect(getByTestId('loading-indicator')).toBeTruthy();
    });
    expect(mockBack).not.toHaveBeenCalled();
    expect(mockLeaveGroupCall).not.toHaveBeenCalled();
  });

  it('sort avec un message quand je ne figure pas dans la liste des participants', async () => {
    mockParticipants = [participant('user-2', 'joined', 'participant', 'Bob')];

    const { getByText } = await render(
      <GroupCallScreen callId="call-group-1" conversationId="conv-group-1" />
    );

    await waitFor(() => {
      expect(getByText('Tu ne participes pas à cet appel.')).toBeTruthy();
    });

    await waitFor(
      () => {
        expect(mockBack).toHaveBeenCalled();
      },
      { timeout: 3000 }
    );
  });

  it('échoue proprement si LiveKit n est pas connecté après joinGroupCall', async () => {
    mockRoomState = 'disconnected';
    mockParticipants = [participant('user-1', 'accepted', 'organizer', 'Alice')];

    const { getByText } = await render(
      <GroupCallScreen callId="call-group-1" conversationId="conv-group-1" />
    );

    await waitFor(() => {
      expect(mockJoinGroupCall).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(mockConnect).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(mockLeaveGroupCall).toHaveBeenCalledTimes(1);
      expect(mockLeaveGroupCall).toHaveBeenCalledWith('call-group-1');
    });
    await waitFor(() => {
      expect(getByText("Impossible de rejoindre l'appel.")).toBeTruthy();
    });
    await waitFor(
      () => {
        expect(mockBack).toHaveBeenCalled();
      },
      { timeout: 3000 }
    );
  });

  it('échoue proprement si LiveKit n est pas connecté en reprise joining', async () => {
    mockRoomState = 'disconnected';
    mockParticipants = [participant('user-1', 'joining', 'organizer', 'Alice')];

    await render(
      <GroupCallScreen callId="call-group-1" conversationId="conv-group-1" />
    );

    await waitFor(() => {
      expect(mockLeaveGroupCall).toHaveBeenCalledTimes(1);
      expect(mockLeaveGroupCall).toHaveBeenCalledWith('call-group-1');
    });
    expect(mockJoinGroupCall).not.toHaveBeenCalled();
    await waitFor(
      () => {
        expect(mockBack).toHaveBeenCalled();
      },
      { timeout: 3000 }
    );
  });

  it('échoue proprement si LiveKit n est pas connecté en reprise joined', async () => {
    mockRoomState = 'disconnected';
    mockParticipants = [participant('user-1', 'joined', 'organizer', 'Alice')];

    await render(
      <GroupCallScreen callId="call-group-1" conversationId="conv-group-1" />
    );

    await waitFor(() => {
      expect(mockLeaveGroupCall).toHaveBeenCalledTimes(1);
      expect(mockLeaveGroupCall).toHaveBeenCalledWith('call-group-1');
    });
    expect(mockJoinGroupCall).not.toHaveBeenCalled();
    await waitFor(
      () => {
        expect(mockBack).toHaveBeenCalled();
      },
      { timeout: 3000 }
    );
  });

  it('met à jour le chrono quand l appel passe en ongoing', async () => {
    mockParticipants = [participant('user-1', 'joined', 'organizer', 'Alice')];
    const startedAt = new Date().toISOString();
    mockGetCallById.mockResolvedValue({
      ...baseCall,
      status: 'ongoing',
      started_at: startedAt,
    });
    mockCallStatusReturn = { callStatus: 'ongoing', hasAccepted: true, error: '' };

    const { getByText } = await render(
      <GroupCallScreen callId="call-group-1" conversationId="conv-group-1" />
    );

    await waitFor(() => {
      expect(mockGetCallById).toHaveBeenCalledWith('call-group-1');
    });
    await waitFor(() => {
      expect(getByText(/Appel audio de groupe •/)).toBeTruthy();
    });
  });
});
