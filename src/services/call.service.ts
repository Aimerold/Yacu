import { supabase } from '@/lib/supabase';

export type CallStatus =
  | 'ringing'
  | 'accepted'
  | 'ongoing'
  | 'declined'
  | 'missed'
  | 'ended'
  | 'failed'
  | 'cancelled'
  | 'busy';

export type CallEndReason =
  | 'hangup'
  | 'missed'
  | 'cancelled'
  | 'declined'
  | 'busy'
  | 'network'
  | 'timeout';

export type CallMode = 'audio' | 'video';

export type CallType = 'private' | 'group';

export type Call = {
  id: string;
  conversation_id: string;
  caller_id: string;
  /** `null` pour les appels de groupe. */
  callee_id: string | null;
  status: CallStatus;
  end_reason: CallEndReason | null;
  type: CallType;
  mode: CallMode;
  created_at: string;
  started_at: string | null;
  ended_at: string | null;
};

/** Erreur métier d'appel, porte un code stable pour les consommateurs. */
export class CallError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'CallError';
  }
}

function getRpcErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) {
    const raw = (error as { message: string }).message;
    if (typeof raw === 'string' && /^[a-z0-9_]+$/.test(raw)) return raw;
  }

  return 'unknown_error';
}

async function getCurrentUserId(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();

  if (error || !data.session) {
    throw new Error('Session expired. Sign in again.');
  }

  return data.session.user.id;
}

async function startPrivateCall(
  conversationId: string,
  calleeId: string,
  mode: CallMode
): Promise<Call> {
  const { data, error } = await supabase.rpc('start_call', {
    p_conversation_id: conversationId,
    p_callee_id: calleeId,
    p_mode: mode,
  });

  if (error) {
    const code = getRpcErrorCode(error);

    if (code === 'call_already_ringing') {
      throw new CallError(
        'call_already_ringing',
        'A call is already in progress in this conversation.'
      );
    }

    if (code === 'user_already_in_call') {
      throw new CallError('user_already_in_call', 'A call is already in progress.');
    }

    if (code === 'invalid_call_mode') {
      throw new CallError('invalid_call_mode', 'Invalid call mode.');
    }

    throw new CallError(code, error.message);
  }

  return data as Call;
}

/** Démarre un appel audio dans une conversation privée. */
export async function startAudioCall(
  conversationId: string,
  calleeId: string
): Promise<Call> {
  return startPrivateCall(conversationId, calleeId, 'audio');
}

/** Démarre un appel vidéo dans une conversation privée. */
export async function startVideoCall(
  conversationId: string,
  calleeId: string
): Promise<Call> {
  return startPrivateCall(conversationId, calleeId, 'video');
}

/** Démarre un appel de groupe. */
export async function startGroupCall(
  conversationId: string,
  mode: CallMode,
  inviteeIds: string[]
): Promise<Call> {
  const { data, error } = await supabase.rpc('start_group_call', {
    p_conversation_id: conversationId,
    p_mode: mode,
    p_invitee_ids: inviteeIds,
  });

  if (error) {
    const code = getRpcErrorCode(error);

    if (code === 'call_already_ringing') {
      throw new CallError(
        'call_already_ringing',
        'A call is already in progress in this conversation.'
      );
    }

    if (code === 'user_already_in_call') {
      throw new CallError('user_already_in_call', 'A call is already in progress.');
    }

    if (code === 'invalid_call_mode') {
      throw new CallError('invalid_call_mode', 'Invalid call mode.');
    }

    throw new CallError(code, error.message);
  }

  return data as Call;
}

/** Accepte une invitation à un appel de groupe. */
export async function acceptGroupCallInvitation(callId: string): Promise<void> {
  const { error } = await supabase.rpc('accept_call_invitation', {
    p_call_id: callId,
  });

  if (error) throw new CallError(getRpcErrorCode(error), error.message);
}

/** Refuse une invitation à un appel de groupe. */
export async function declineGroupCallInvitation(callId: string): Promise<void> {
  const { error } = await supabase.rpc('decline_call_invitation', {
    p_call_id: callId,
  });

  if (error) throw new CallError(getRpcErrorCode(error), error.message);
}

/** Rejoint un appel de groupe en cours. */
export async function joinGroupCall(callId: string): Promise<void> {
  const { error } = await supabase.rpc('join_call', { p_call_id: callId });

  if (error) throw new CallError(getRpcErrorCode(error), error.message);
}

/** Quitte un appel de groupe en cours. */
export async function leaveGroupCall(callId: string): Promise<void> {
  const { error } = await supabase.rpc('leave_call', { p_call_id: callId });

  if (error) throw new CallError(getRpcErrorCode(error), error.message);
}

/** Termine un appel de groupe. */
export async function endGroupCall(
  callId: string,
  endReason: CallEndReason = 'hangup'
): Promise<void> {
  const { error } = await supabase.rpc('end_call_group', {
    p_call_id: callId,
    p_end_reason: endReason,
  });

  if (error) throw new CallError(getRpcErrorCode(error), error.message);
}

/** Met à jour le statut d'un appel : uniquement pour l'acceptation. */
export async function updateCallStatus(
  callId: string,
  status: 'accepted'
): Promise<void> {
  const { error } = await supabase.rpc('update_call_status', {
    p_call_id: callId,
    p_new_status: status,
  });

  if (error) throw new CallError(getRpcErrorCode(error), error.message);
}

/** Termine un appel avec un statut terminal et une raison de fin. */
export async function endCall(
  callId: string,
  status: Exclude<CallStatus, 'ringing' | 'accepted' | 'ongoing'>,
  endReason?: CallEndReason
): Promise<void> {
  const { error } = await supabase.rpc('end_call', {
    p_call_id: callId,
    p_status: status,
    p_end_reason: endReason ?? null,
  });

  if (error) throw new CallError(getRpcErrorCode(error), error.message);
}

/** Marque un appel comme manqué après un délai sans réponse. */
export async function markCallMissed(
  callId: string,
  endReason: 'timeout' | 'cancelled' = 'timeout'
): Promise<void> {
  const { error } = await supabase.rpc('mark_call_missed', {
    p_call_id: callId,
    p_end_reason: endReason,
  });

  if (error) throw new CallError(getRpcErrorCode(error), error.message);
}

/** Statuts possibles d'une ligne de call_participants. */
export type CallParticipantStatus =
  | 'invited'
  | 'accepted'
  | 'joining'
  | 'joined'
  | 'declined'
  | 'missed'
  | 'left';

/** Participant affiché dans l'écran d'appel de groupe. */
export type GroupCallParticipant = {
  userId: string;
  role: 'organizer' | 'participant';
  status: CallParticipantStatus;
  name: string;
  avatarUrl: string | null;
};

/** Retourne le type d'un appel ('private' ou 'group'). */
export async function getCallType(callId: string): Promise<CallType | null> {
  const { data, error } = await supabase
    .from('calls')
    .select('type')
    .eq('id', callId)
    .maybeSingle();

  if (error) throw new CallError(getRpcErrorCode(error), error.message);

  return (data?.type as CallType | undefined) ?? null;
}

/** Récupère les participants d'un appel de groupe. */
export async function getGroupCallParticipants(
  callId: string
): Promise<GroupCallParticipant[]> {
  const { data, error } = await supabase
    .from('call_participants')
    .select(
      `
      user_id,
      role,
      status,
      profile:profiles!call_participants_user_id_fkey(
        username,
        display_name,
        full_name,
        avatar_url
      )
    `
    )
    .eq('call_id', callId);

  if (error) throw new CallError(getRpcErrorCode(error), error.message);

  return ((data ?? []) as unknown as {
    user_id: string;
    role: string;
    status: string;
    profile:
      | {
          username?: string | null;
          display_name?: string | null;
          full_name?: string | null;
          avatar_url?: string | null;
        }
      | {
          username?: string | null;
          display_name?: string | null;
          full_name?: string | null;
          avatar_url?: string | null;
        }[];
  }[]).map((row) => {
    const rawProfile = Array.isArray(row.profile)
      ? row.profile[0]
      : row.profile;

    const name =
      rawProfile?.full_name ||
      rawProfile?.display_name ||
      rawProfile?.username ||
      'User';

    return {
      userId: row.user_id,
      role: row.role === 'organizer' ? 'organizer' : 'participant',
      status: row.status as CallParticipantStatus,
      name,
      avatarUrl: rawProfile?.avatar_url ?? null,
    };
  });
}

/** Informations affichées dans le modal d'invitation à un appel de groupe. */
export type GroupCallInvitationInfo = {
  callerName: string;
  callerAvatar: string | null;
  groupName: string;
  mode: CallMode;
};

/** Récupère les informations d'invitation d'un appel de groupe. */
export async function getGroupCallInvitationInfo(
  callId: string
): Promise<GroupCallInvitationInfo | null> {
  const { data, error } = await supabase
    .from('calls')
    .select(
      `
      id,
      mode,
      caller:profiles!calls_caller_id_fkey(
        id,
        full_name,
        username,
        display_name,
        avatar_url
      ),
      conversation:conversations!calls_conversation_id_fkey(
        id,
        name,
        avatar_url
      )
    `
    )
    .eq('id', callId)
    .eq('type', 'group')
    .maybeSingle();

  if (error) {
    if (__DEV__) {
      console.error('[getGroupCallInvitationInfo]', error.message);
    }
    return null;
  }

  if (!data) return null;

  const typedData = data as unknown as Record<string, unknown>;

  const rawCaller = typedData.caller;
  const callerRow = Array.isArray(rawCaller) ? rawCaller[0] : rawCaller;
  const caller = callerRow as
    | {
        full_name?: string | null;
        display_name?: string | null;
        username?: string | null;
        avatar_url?: string | null;
      }
    | undefined;

  const rawConversation = typedData.conversation;
  const conversationRow = Array.isArray(rawConversation)
    ? rawConversation[0]
    : rawConversation;
  const conversation = conversationRow as
    | { name?: string | null; avatar_url?: string | null }
    | undefined;

  const callerName =
    caller?.full_name ||
    caller?.display_name ||
    caller?.username ||
    'Caller';

  return {
    callerName,
    callerAvatar: caller?.avatar_url ?? null,
    groupName: conversation?.name || 'Group',
    mode: (typedData.mode as CallMode) ?? 'audio',
  };
}

/** Retourne les informations d'un appel. */
export async function getCallById(callId: string): Promise<Call | null> {
  const { data, error } = await supabase
    .from('calls')
    .select(
      'id, conversation_id, caller_id, callee_id, status, end_reason, type, mode, started_at, ended_at, created_at'
    )
    .eq('id', callId)
    .maybeSingle();

  if (error) throw new CallError(getRpcErrorCode(error), error.message);

  return (data as Call | null) ?? null;
}

/** Récupère le dernier appel d'une conversation. */
export async function getLatestCall(
  conversationId: string
): Promise<Call | null> {
  const { data, error } = await supabase
    .from('calls')
    .select('*')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw new CallError(getRpcErrorCode(error), error.message);

  return data as Call | null;
}

/** Récupère l'appel et les informations du correspondant. */
export async function getCallWithParticipant(callId: string) {
  const { data: sessionData } = await supabase.auth.getSession();

  const currentUserId = sessionData.session?.user.id;

  if (!currentUserId) {
    throw new Error('Not signed in.');
  }

  const { data, error } = await supabase
    .from('calls')
    .select(
      `
      id,
      conversation_id,
      caller_id,
      callee_id,
      status,
      end_reason,
      type,
      mode,
      created_at,
      started_at,
      ended_at,
      caller:profiles!calls_caller_id_fkey(
        id,
        full_name,
        username,
        display_name,
        avatar_url
      ),
      callee:profiles!calls_callee_id_fkey(
        id,
        full_name,
        username,
        display_name,
        avatar_url
      )
    `
    )
    .eq('id', callId)
    .single();

  if (error) throw new CallError(getRpcErrorCode(error), error.message);

  if (!data) {
    throw new Error('Call not found.');
  }

  const isCaller = data.caller_id === currentUserId;

  const participantData = isCaller ? data.callee : data.caller;

  const participant = Array.isArray(participantData)
    ? participantData[0]
    : participantData;

  if (!participant) {
    throw new Error('Contact not found.');
  }

  const displayName =
    participant.full_name ||
    participant.display_name ||
    participant.username ||
    'User';

  return {
    call: data as unknown as Call,
    participant: {
      id: participant.id,
      fullName: displayName,
      avatarUrl: participant.avatar_url,
    },
  };
}

/** Récupère l'historique des appels de l'utilisateur. */
export async function getCallHistory() {
  const currentUserId = await getCurrentUserId();

  const { data, error } = await supabase
    .from('calls')
    .select(
      `
      id,
      conversation_id,
      caller_id,
      callee_id,
      status,
      end_reason,
      type,
      mode,
      created_at,
      started_at,
      ended_at,
      caller:profiles!calls_caller_id_fkey(
        id,
        full_name,
        username,
        display_name,
        avatar_url
      ),
      callee:profiles!calls_callee_id_fkey(
        id,
        full_name,
        username,
        display_name,
        avatar_url
      )
    `
    )
    .or(`caller_id.eq.${currentUserId},callee_id.eq.${currentUserId}`)
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) throw new CallError(getRpcErrorCode(error), error.message);

  return (data ?? []).map((item) => {
    const isCaller = item.caller_id === currentUserId;

    const participantData = isCaller ? item.callee : item.caller;

    const participant = Array.isArray(participantData)
      ? participantData[0]
      : participantData;

    const displayName =
      participant?.full_name ||
      participant?.display_name ||
      participant?.username ||
      'User';

    return {
      id: item.id,
      conversationId: item.conversation_id,
      callerId: item.caller_id,
      calleeId: item.callee_id,
      status: item.status,
      endReason: item.end_reason,
      type: item.type,
      mode: item.mode,
      createdAt: item.created_at,
      startedAt: item.started_at,
      endedAt: item.ended_at,
      isIncoming: !isCaller,
      participantName: displayName,
      participantAvatar: participant?.avatar_url || null,
    };
  });
}
