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
    throw new Error('Session invalide. Reconnecte-toi.');
  }

  const { data, error } = await supabase.functions.invoke(
    'generate-call-token',
    { body: { callId, conversationId } }
  );

  if (error) {
    throw new Error(
      error.message || 'Impossible de rejoindre l’appel.'
    );
  }

  if (!data?.url || !data?.token || !data?.room) {
    throw new Error('Réponse invalide du serveur d’appel.');
  }

  return data as LiveKitConnection;
}

