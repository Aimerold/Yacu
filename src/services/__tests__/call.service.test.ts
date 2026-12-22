import {
  acceptGroupCallInvitation,
  declineGroupCallInvitation,
  endGroupCall,
  getGroupCallInvitationInfo,
  joinGroupCall,
  leaveGroupCall,
  startGroupCall,
} from '@/services/call.service';

const mockRpc = jest.fn();
const mockFromChain = {
  select: jest.fn().mockReturnThis(),
  eq: jest.fn().mockReturnThis(),
  in: jest.fn().mockReturnThis(),
  maybeSingle: jest.fn().mockResolvedValue({ data: null, error: null }),
};

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
    from: jest.fn(() => mockFromChain),
  },
}));

describe('call.service - group calls', () => {
  beforeEach(() => {
    mockRpc.mockReset();
    mockFromChain.select.mockClear().mockReturnThis();
    mockFromChain.eq.mockClear().mockReturnThis();
    mockFromChain.in.mockClear().mockReturnThis();
    mockFromChain.maybeSingle.mockClear().mockResolvedValue({
      data: null,
      error: null,
    });
  });

  const groupCall = {
    id: 'call-group-1',
    conversation_id: 'conv-group-1',
    caller_id: 'user-1',
    callee_id: null,
    status: 'ringing',
    end_reason: null,
    type: 'group',
    mode: 'audio',
    created_at: new Date().toISOString(),
    started_at: null,
    ended_at: null,
  };

  it('startGroupCall démarre un appel de groupe audio', async () => {
    mockRpc.mockResolvedValue({ data: groupCall, error: null });

    const result = await startGroupCall('conv-group-1', 'audio', [
      'user-2',
      'user-3',
    ]);

    expect(mockRpc).toHaveBeenCalledTimes(1);
    expect(mockRpc).toHaveBeenCalledWith('start_group_call', {
      p_conversation_id: 'conv-group-1',
      p_mode: 'audio',
      p_invitee_ids: ['user-2', 'user-3'],
    });
    expect(result).toEqual(groupCall);
    expect(result.callee_id).toBeNull();
  });

  it('startGroupCall démarre un appel de groupe vidéo', async () => {
    const videoCall = { ...groupCall, mode: 'video' };
    mockRpc.mockResolvedValue({ data: videoCall, error: null });

    const result = await startGroupCall('conv-group-1', 'video', ['user-2']);

    expect(mockRpc).toHaveBeenCalledWith('start_group_call', {
      p_conversation_id: 'conv-group-1',
      p_mode: 'video',
      p_invitee_ids: ['user-2'],
    });
    expect(result.mode).toBe('video');
  });

  it('startGroupCall traduit call_already_ringing', async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: { message: 'call_already_ringing' },
    });

    await expect(
      startGroupCall('conv-group-1', 'audio', ['user-2'])
    ).rejects.toThrow('Un appel est déjà en cours dans cette conversation.');
  });

  it('startGroupCall traduit user_already_in_call', async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: { message: 'user_already_in_call' },
    });

    await expect(
      startGroupCall('conv-group-1', 'audio', ['user-2'])
    ).rejects.toThrow('Un appel est déjà en cours.');
  });

  it('startGroupCall traduit invalid_call_mode', async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: { message: 'invalid_call_mode' },
    });

    await expect(
      startGroupCall('conv-group-1', 'audio', ['user-2'])
    ).rejects.toThrow("Mode d'appel invalide.");
  });

  it('startGroupCall propage une erreur inconnue', async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: { message: 'unknown_error' },
    });

    await expect(
      startGroupCall('conv-group-1', 'audio', ['user-2'])
    ).rejects.toThrow('unknown_error');
  });

  it('acceptGroupCallInvitation appelle accept_call_invitation', async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });

    await acceptGroupCallInvitation('call-group-1');

    expect(mockRpc).toHaveBeenCalledWith('accept_call_invitation', {
      p_call_id: 'call-group-1',
    });
  });

  it('declineGroupCallInvitation appelle decline_call_invitation', async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });

    await declineGroupCallInvitation('call-group-1');

    expect(mockRpc).toHaveBeenCalledWith('decline_call_invitation', {
      p_call_id: 'call-group-1',
    });
  });

  it('joinGroupCall appelle join_call', async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });

    await joinGroupCall('call-group-1');

    expect(mockRpc).toHaveBeenCalledWith('join_call', {
      p_call_id: 'call-group-1',
    });
  });

  it('leaveGroupCall appelle leave_call', async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });

    await leaveGroupCall('call-group-1');

    expect(mockRpc).toHaveBeenCalledWith('leave_call', {
      p_call_id: 'call-group-1',
    });
  });

  it('endGroupCall termine avec hangup par défaut', async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });

    await endGroupCall('call-group-1');

    expect(mockRpc).toHaveBeenCalledWith('end_call_group', {
      p_call_id: 'call-group-1',
      p_end_reason: 'hangup',
    });
  });

  it('endGroupCall accepte une raison personnalisée', async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });

    await endGroupCall('call-group-1', 'network');

    expect(mockRpc).toHaveBeenCalledWith('end_call_group', {
      p_call_id: 'call-group-1',
      p_end_reason: 'network',
    });
  });

  it('les actions de groupe propagent une erreur Supabase', async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: { message: 'invitation_not_found' },
    });

    await expect(acceptGroupCallInvitation('call-group-1')).rejects.toThrow(
      'invitation_not_found'
    );
  });

  it('getGroupCallInvitationInfo retourne les informations de groupe', async () => {
    mockFromChain.maybeSingle.mockResolvedValue({
      data: {
        id: 'call-group-1',
        mode: 'video',
        caller: [
          {
            full_name: 'Alice',
            display_name: null,
            username: 'alice',
            avatar_url: 'https://avatar',
          },
        ],
        conversation: [
          {
            name: 'Les potes',
            avatar_url: null,
          },
        ],
      },
      error: null,
    });

    const result = await getGroupCallInvitationInfo('call-group-1');

    expect(result).toEqual({
      callerName: 'Alice',
      callerAvatar: 'https://avatar',
      groupName: 'Les potes',
      mode: 'video',
    });
  });

  it('getGroupCallInvitationInfo retourne null en l absence de données', async () => {
    mockFromChain.maybeSingle.mockResolvedValue({ data: null, error: null });

    const result = await getGroupCallInvitationInfo('call-group-1');

    expect(result).toBeNull();
  });
});
