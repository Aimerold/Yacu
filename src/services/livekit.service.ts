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
  const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const apiKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!supabaseUrl || !apiKey) {
    throw new Error('Configuration Supabase manquante dans ce build.');
  }

  const { data } = await supabase.auth.getSession();
  const accessToken = data.session?.access_token;

  if (!accessToken) {
    throw new Error('Session invalide. Reconnecte-toi.');
  }

  const response = await fetch(
    `${supabaseUrl}/functions/v1/generate-call-token`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
        apikey: apiKey,
      },
      body: JSON.stringify({ callId, conversationId }),
    }
  );

  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(
      payload?.error ?? 'Impossible de rejoindre l’appel.'
    );
  }

  return payload as LiveKitConnection;
}




