import { createClient } from 'npm:@supabase/supabase-js@2';
const SUPABASE_SECRET_KEYS = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS'));
const supabase = createClient(Deno.env.get('SUPABASE_URL'), SUPABASE_SECRET_KEYS['default']);

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

Deno.serve(async (req)=>{
  try {
    const webhookSecret = Deno.env.get('PUSH_WEBHOOK_SECRET');
    const providedSecret = req.headers.get('x-webhook-secret');
    if (!webhookSecret || !providedSecret || !safeEqual(providedSecret, webhookSecret)) {
      return new Response('unauthorized', {
        status: 401
      });
    }
    const payload = await req.json();
    const call = payload.record;
    // On n'envoie la notification que si l'appel est en train de sonner.
    // Les statuts terminaux (ended, declined, missed, cancelled, failed, busy)
    // ne doivent pas générer de notification push : ils sont reportés via un message call_log.
    if (!call || call.status !== 'ringing') {
      console.log('send-call-notification ignored:', call?.status);
      return new Response('ignored', {
        status: 200
      });
    }
    // Récupérer les tokens du destinataire (le callee)
    const { data: tokens } = await supabase.from('push_tokens').select('token').eq('user_id', call.callee_id);
    if (!tokens || tokens.length === 0) {
      return new Response('no_tokens', {
        status: 200
      });
    }
    // Récupérer le nom de l'appelant (avec fallback)
    const { data: caller } = await supabase.from('profiles').select('full_name, display_name, username').eq('id', call.caller_id).single();
    const callerName = caller?.full_name || caller?.display_name || caller?.username || 'Quelqu’un';
    // Préparer les notifications
    const messages = tokens.map((item)=>({
        to: item.token,
        sound: 'default',
        priority: 'high',
        channelId: 'calls',
        title: 'Appel entrant',
        body: `${callerName} t’appelle`,
        data: {
          type: 'incoming_call',
          callId: call.id,
          conversationId: call.conversation_id
        }
      }));
    // Envoyer à Expo
    await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(messages)
    });
    return new Response('sent', {
      status: 200
    });
  } catch (error) {
    console.error('send-call-notification failed:', error);
    return new Response('error', {
      status: 500
    });
  }
});
