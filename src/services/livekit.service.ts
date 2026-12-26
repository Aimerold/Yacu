import { supabase } from '@/lib/supabase';

export type LiveKitConnection = {
  url: string;
  token: string;
  room: string;
};

export async function getLiveKitConnection(
  callId: string,
  conversationId: string
): Promise<LiveKitConnection> {
  const { data: sessionData } = await supabase.auth.getSession();

  if (!sessionData.session) {
    throw new Error('Session expired. Sign in again.');
  }

  const { data, error } = await supabase.functions.invoke(
    'generate-call-token',
    { body: { callId, conversationId } }
  );

  if (error) {
    throw new Error(
      error.message || 'Unable to join the call.'
    );
  }

  if (!data?.url || !data?.token || !data?.room) {
    throw new Error('Invalid response from the call server.');
  }

  return data as LiveKitConnection;
}

