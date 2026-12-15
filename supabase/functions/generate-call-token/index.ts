import { createClient } from 'npm:@supabase/supabase-js@2';
import { AccessToken } from 'npm:livekit-server-sdk@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(
      JSON.stringify({ error: 'Method not allowed.' }),
      { status: 405, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader) {
    return new Response(
      JSON.stringify({ error: 'Missing authorization header.' }),
      { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  // 1. Client Supabase pour vérifier l'utilisateur (avec la clé anon)
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_ANON_KEY') ?? '',
    {
      global: { headers: { Authorization: authHeader } },
    }
  );

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return new Response(
      JSON.stringify({ error: 'Invalid session.' }),
      { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  // 2. Récupération du body
  let body: { callId?: string; conversationId?: string };
  try {
    body = await req.json();
  } catch {
    return new Response(
      JSON.stringify({ error: 'Invalid JSON body.' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  const { callId, conversationId } = body;
  if (!callId || !conversationId) {
    return new Response(
      JSON.stringify({ error: 'callId and conversationId are required.' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  // 3. Client Admin pour lire la table 'calls' (avec la clé service_role)
  const serviceClient = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  );

  const { data: call, error: callError } = await serviceClient
    .from('calls')
    .select('id, conversation_id, caller_id, callee_id, status')
    .eq('id', callId)
    .eq('conversation_id', conversationId)
    .maybeSingle();

  if (callError || !call) {
    return new Response(
      JSON.stringify({ error: 'Call not found.' }),
      { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  // 4. Vérification que l'utilisateur fait bien partie de l'appel
  if (call.caller_id !== user.id && call.callee_id !== user.id) {
    return new Response(
      JSON.stringify({ error: 'Forbidden.' }),
      { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  if (call.status !== 'ringing' && call.status !== 'accepted') {
    return new Response(
      JSON.stringify({ error: 'Call is not active.' }),
      { status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  // 5. Configuration LiveKit
  const liveKitUrl = Deno.env.get('LIVEKIT_URL');
  const liveKitApiKey = Deno.env.get('LIVEKIT_API_KEY');
  const liveKitApiSecret = Deno.env.get('LIVEKIT_API_SECRET');

  if (!liveKitUrl || !liveKitApiKey || !liveKitApiSecret) {
    return new Response(
      JSON.stringify({ error: 'LiveKit is not configured.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  // 6. Génération du Token LiveKit
  // TTL porté à 3 heures pour couvrir les appels longs sans reconnexion.
  const token = new AccessToken(liveKitApiKey, liveKitApiSecret, {
    identity: user.id,
    ttl: 3 * 60 * 60,
  });

  token.addGrant({
    room: `call:${callId}`,
    roomJoin: true,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
  });

  const jwt = await token.toJwt(); // Ici, le await est bien présent

  return new Response(
    JSON.stringify({
      url: liveKitUrl,
      token: jwt,
      room: `call:${callId}`,
    }),
    {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    }
  );
});







