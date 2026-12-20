import { render, fireEvent, waitFor } from '@testing-library/react-native';
import CallLogMessage from '@/features/messages/components/CallLogMessage';

const CALLER_ID = 'user-caller';
const CALLEE_ID = 'user-callee';
const CONVERSATION_ID = 'conv-1';
const CREATED_AT = '2026-12-10T14:05:00.000Z';

jest.mock('@/services/call.service', () => ({
  startAudioCall: jest.fn(),
  startVideoCall: jest.fn(),
}));

import { startAudioCall, startVideoCall } from '@/services/call.service';

function makePayload(overrides: Partial<Record<string, unknown>> = {}) {
  return JSON.stringify({
    callerId: CALLER_ID,
    calleeId: CALLEE_ID,
    status: 'ended',
    endReason: 'hangup',
    durationSeconds: 134,
    ...overrides,
  });
}

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));

describe('CallLogMessage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('affiche "Appel sortant" avec la durée pour l\'appelant', async () => {
    const { getByText } = await render(
      <CallLogMessage
        myId={CALLER_ID}
        content={makePayload()}
        conversationId={CONVERSATION_ID}
        createdAt={CREATED_AT}
        mine
      />
    );

    expect(getByText('Appel sortant')).toBeTruthy();
    expect(getByText(/2:14/)).toBeTruthy();
  });

  it('affiche "Appel entrant" avec la durée pour le destinataire', async () => {
    const { getByText } = await render(
      <CallLogMessage
        myId={CALLEE_ID}
        content={makePayload()}
        conversationId={CONVERSATION_ID}
        createdAt={CREATED_AT}
        mine={false}
      />
    );

    expect(getByText('Appel entrant')).toBeTruthy();
    expect(getByText(/2:14/)).toBeTruthy();
  });

  it('affiche "Appel annulé" pour l\'appelant qui a annulé', async () => {
    const { getByText } = await render(
      <CallLogMessage
        myId={CALLER_ID}
        content={makePayload({ status: 'missed', endReason: 'cancelled' })}
        conversationId={CONVERSATION_ID}
        createdAt={CREATED_AT}
        mine
      />
    );

    expect(getByText('Appel annulé')).toBeTruthy();
  });

  it('affiche "Appel manqué" pour le destinataire d\'un appel annulé', async () => {
    const { getByText } = await render(
      <CallLogMessage
        myId={CALLEE_ID}
        content={makePayload({ status: 'missed', endReason: 'cancelled' })}
        conversationId={CONVERSATION_ID}
        createdAt={CREATED_AT}
        mine={false}
      />
    );

    expect(getByText('Appel manqué')).toBeTruthy();
  });

  it('affiche "Appel refusé" pour un appel décliné', async () => {
    const { getByText } = await render(
      <CallLogMessage
        myId={CALLER_ID}
        content={makePayload({ status: 'declined', endReason: 'declined' })}
        conversationId={CONVERSATION_ID}
        createdAt={CREATED_AT}
        mine
      />
    );

    expect(getByText('Appel refusé')).toBeTruthy();
  });

  it('affiche "Occupé" pour un appel busy', async () => {
    const { getByText } = await render(
      <CallLogMessage
        myId={CALLER_ID}
        content={makePayload({ status: 'busy', endReason: 'busy', durationSeconds: 0 })}
        conversationId={CONVERSATION_ID}
        createdAt={CREATED_AT}
        mine
      />
    );

    expect(getByText('Occupé')).toBeTruthy();
  });

  it('affiche "Appel échoué" pour un appel failed', async () => {
    const { getByText } = await render(
      <CallLogMessage
        myId={CALLER_ID}
        content={makePayload({ status: 'failed', endReason: 'network' })}
        conversationId={CONVERSATION_ID}
        createdAt={CREATED_AT}
        mine
      />
    );

    expect(getByText('Appel échoué')).toBeTruthy();
  });

  it('relance l\'appel au clic', async () => {
    (startAudioCall as jest.Mock).mockResolvedValue({ id: 'call-2', conversation_id: CONVERSATION_ID });

    const { getByText } = await render(
      <CallLogMessage
        myId={CALLER_ID}
        content={makePayload()}
        conversationId={CONVERSATION_ID}
        createdAt={CREATED_AT}
        mine
      />
    );

    fireEvent.press(getByText('Appel sortant'));

    await waitFor(() => {
      expect(startAudioCall).toHaveBeenCalledWith(CONVERSATION_ID, CALLEE_ID);
      expect(mockPush).toHaveBeenCalledWith({
        pathname: '/call/[callId]',
        params: { callId: 'call-2', conversationId: CONVERSATION_ID },
      });
    });
  });

  it('relance un appel vidéo au clic', async () => {
    (startVideoCall as jest.Mock).mockResolvedValue({ id: 'call-3', conversation_id: CONVERSATION_ID });

    const { getByText } = await render(
      <CallLogMessage
        myId={CALLER_ID}
        content={makePayload({ mode: 'video' })}
        conversationId={CONVERSATION_ID}
        createdAt={CREATED_AT}
        mine
      />
    );

    fireEvent.press(getByText('Appel vidéo sortant'));

    await waitFor(() => {
      expect(startVideoCall).toHaveBeenCalledWith(CONVERSATION_ID, CALLEE_ID);
      expect(mockPush).toHaveBeenCalledWith({
        pathname: '/call/[callId]',
        params: { callId: 'call-3', conversationId: CONVERSATION_ID },
      });
    });
  });

  it('ne relance pas l\'appel si désactivé', async () => {
    const { getByText } = await render(
      <CallLogMessage
        myId={CALLER_ID}
        content={makePayload()}
        conversationId={CONVERSATION_ID}
        createdAt={CREATED_AT}
        mine
        disabled
      />
    );

    fireEvent.press(getByText('Appel sortant'));

    expect(startAudioCall).not.toHaveBeenCalled();
  });
});
