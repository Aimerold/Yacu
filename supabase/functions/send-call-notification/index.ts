import { createClient } from 'npm:@supabase/supabase-js@2';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

Deno.serve(async (req) => {
  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const secretKeysRaw = Deno.env.get('SUPABASE_SECRET_KEYS');
    const webhookSecret = Deno.env.get('PUSH_WEBHOOK_SECRET');

    if (!supabaseUrl || !secretKeysRaw || !webhookSecret) {
      console.error('send-call-notification: configuration serveur incomplète');
      return json({ error: 'server_misconfigured' }, 500);
    }

    let secretKeys: Record<string, string>;
    try {
      secretKeys = JSON.parse(secretKeysRaw);
    } catch {
      console.error('send-call-notification: SUPABASE_SECRET_KEYS invalide');
      return json({ error: 'server_misconfigured' }, 500);
    }

    const serviceKey = secretKeys['default'];
    if (!serviceKey) {
      console.error('send-call-notification: clé service_role manquante');
      return json({ error: 'server_misconfigured' }, 500);
    }

    const supabase = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const providedSecret = req.headers.get('x-webhook-secret');
    if (!providedSecret || !safeEqual(providedSecret, webhookSecret)) {
      return json({ error: 'unauthorized' }, 401);
    }

    let payload: { record?: Record<string, unknown> };
    try {
      payload = await req.json();
    } catch {
      return json({ error: 'bad_request' }, 400);
    }

    const call = payload.record;
    // On n'envoie la notification que si l'appel est en train de sonner.
    // Les statuts terminaux (ended, declined, missed, cancelled, failed, busy)
    // ne doivent pas générer de notification push : ils sont reportés via un message call_log.
    if (!call || call.status !== 'ringing') {
      console.log('send-call-notification ignored:', call?.status);
      return json({ skipped: call?.status ?? 'no_record' });
    }

    const calleeId = call.callee_id;
    if (typeof calleeId !== 'string') {
      return json({ error: 'bad_request' }, 400);
    }

    // Récupérer les tokens du destinataire (le callee)
    const { data: tokens } = await supabase
      .from('push_tokens')
      .select('token')
      .eq('user_id', calleeId);

    if (!tokens || tokens.length === 0) {
      return json({ skipped: 'no_tokens' });
    }

    // Respecter les préférences utilisateur : par défaut activées.
    const { data: settings } = await supabase
      .from('user_settings')
      .select('push_notifications_enabled')
      .eq('user_id', calleeId)
      .maybeSingle();

    if (settings?.push_notifications_enabled === false) {
      return json({ skipped: 'notifications_disabled' });
    }

    // Récupérer le nom de l'appelant (avec fallback)
    const { data: caller } = await supabase
      .from('profiles')
      .select('full_name, display_name, username')
      .eq('id', call.caller_id)
      .single();
    const callerName =
      caller?.full_name || caller?.display_name || caller?.username || 'Quelqu’un';

    // Préparer les notifications
    const messages = tokens.map((item) => ({
      to: item.token,
      sound: 'default',
      priority: 'high',
      channelId: 'calls',
      title: 'Appel entrant',
      body: `${callerName} t’appelle`,
      data: {
        type: 'incoming_call',
        callId: call.id,
        conversationId: call.conversation_id,
      },
    }));

    // Envoyer à Expo
    await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(messages),
    });

    return json({ sent: messages.length });
  } catch (error) {
    console.error('send-call-notification failed:', error);
    return json({ error: 'push_failed' }, 500);
  }
});
