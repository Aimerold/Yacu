import { createClient } from 'npm:@supabase/supabase-js@2';
import { AccessToken } from 'npm:livekit-server-sdk@2';

function getEnv(name: string): string {
  return Deno.env.get(name) ?? '';
}

function getServiceRoleKey(): string {
  const plain = getEnv('SUPABASE_SERVICE_ROLE_KEY');
  if (plain) return plain;

  const map = getEnv('SUPABASE_SECRET_KEYS');
  if (map) {
    try {
      const parsed = JSON.parse(map) as Record<string, string>;
      return parsed['default'] ?? '';
    } catch {
      // fall through
    }
  }
  return '';
}

function isValidUuid(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  );
}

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

  const supabaseUrl = getEnv('SUPABASE_URL');
  const anonKey = getEnv('SUPABASE_ANON_KEY');
  const serviceKey = getServiceRoleKey();

  if (!supabaseUrl || !anonKey || !serviceKey) {
    return new Response(
      JSON.stringify({ error: 'Server misconfigured.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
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
  const supabase = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return new Response(
      JSON.stringify({ error: 'Invalid session.' }),
      { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  // 2. Récupération et validation du body
  let body: { callId?: unknown; conversationId?: unknown };
  try {
    body = await req.json();
  } catch {
    return new Response(
      JSON.stringify({ error: 'Invalid JSON body.' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  const { callId, conversationId } = body;
  if (!isValidUuid(callId) || !isValidUuid(conversationId)) {
    return new Response(
      JSON.stringify({ error: 'callId and conversationId must be valid UUIDs.' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  // 3. Client Admin pour lire la table 'calls' (avec la clé service_role)
  const serviceClient = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const deny = (error: string, status: number) =>
    new Response(JSON.stringify({ error }), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  const { data: call, error: callError } = await serviceClient
    .from('calls')
    .select('id, conversation_id, caller_id, callee_id, status, type')
    .eq('id', callId)
    .eq('conversation_id', conversationId)
    .maybeSingle();

  if (callError || !call) return deny('Call not found.', 404);

  const activeStatuses = ['ringing', 'accepted'];

  if (call.type === 'group') {
    const { data: participant } = await serviceClient
      .from('call_participants')
      .select('status')
      .eq('call_id', callId)
      .eq('user_id', user.id)
      .maybeSingle();

    const { data: member } = await serviceClient
      .from('conversation_members')
      .select('user_id')
      .eq('conversation_id', conversationId)
      .eq('user_id', user.id)
      .maybeSingle();

    // Un invité doit avoir accepté et être toujours membre du groupe
    if (!member || !['accepted', 'joining', 'joined'].includes(participant?.status)) {
      return deny('Forbidden.', 403);
    }
    activeStatuses.push('ongoing');
  } else if (call.caller_id !== user.id && call.callee_id !== user.id) {
    return deny('Forbidden.', 403);
  }

  if (!activeStatuses.includes(call.status)) return deny('Call is not active.', 409);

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







