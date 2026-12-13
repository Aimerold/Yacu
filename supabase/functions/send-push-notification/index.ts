import { createClient } from 'npm:@supabase/supabase-js@2';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const ANDROID_CHANNEL_ID = 'messages_v2';
const BODY_MAX_LENGTH = 120;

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

type ExpoTicket = {
  status: 'ok' | 'error';
  message?: string;
  details?: { error?: string };
};

Deno.serve(async (request) => {
  if (request.method !== 'POST') {
    return json({ error: 'method_not_allowed' }, 405);
  }

  const secret = Deno.env.get('PUSH_WEBHOOK_SECRET');
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const secretKeys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')!);
  const serviceKey = secretKeys['default'];

  if (!secret || !supabaseUrl || !serviceKey) {
    return json({ error: 'server_misconfigured' }, 500);
  }

  const provided = request.headers.get('x-webhook-secret') ?? '';
  if (!safeEqual(provided, secret)) {
    return json({ error: 'unauthorized' }, 401);
  }

  let messageId: unknown;
  try {
    const body = await request.json();
    messageId = body?.record?.id ?? body?.message_id;
  } catch {
    return json({ error: 'bad_request' }, 400);
  }

  if (typeof messageId !== 'string') {
    return json({ error: 'bad_request' }, 400);
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    // 1. Récupérer le message (avec file_name et audio_duration_ms)
    const { data: message } = await admin
      .from('messages')
      .select('id, conversation_id, sender_id, type, content, file_name, audio_duration_ms, deleted_at')
      .eq('id', messageId)
      .maybeSingle();

    if (!message || message.deleted_at) {
      return json({ skipped: 'message_unavailable' });
    }

    // Les logs d'appel sont affichés dans le chat, pas comme notification push.
    // Si cette fonction est déployée sans ce garde, l'utilisateur reçoit le JSON
    // brut du call_log (ex. {"status":"ended",...}) à la fin de chaque appel.
    if (message.type === 'call_log') {
      console.log('send-push-notification skipped call_log:', message.id);
      return json({ skipped: 'call_log' });
    }

    // 2. Récupérer la conversation (type inclus)
    const { data: conversation } = await admin
      .from('conversations')
      .select('id, type, user_a_id, user_b_id, name')
      .eq('id', message.conversation_id)
      .maybeSingle();

    if (!conversation) {
      return json({ skipped: 'conversation_unavailable' });
    }

    // 3. Déterminer les destinataires
    let recipientIds: string[] = [];

    if (conversation.type === 'group') {
      const { data: members } = await admin
        .from('conversation_members')
        .select('user_id')
        .eq('conversation_id', conversation.id)
        .neq('user_id', message.sender_id);

      recipientIds = (members ?? []).map((m) => m.user_id);
    } else {
      const recipientId =
        conversation.user_a_id === message.sender_id
          ? conversation.user_b_id
          : conversation.user_a_id;
      if (recipientId) recipientIds = [recipientId];
    }

    if (recipientIds.length === 0) {
      return json({ skipped: 'no_recipients' });
    }

    // 4. Récupérer les tokens
    const { data: devices } = await admin
      .from('push_tokens')
      .select('token, user_id')
      .in('user_id', recipientIds);

    const tokens: string[] = (devices ?? []).map((d) => d.token);

    if (tokens.length === 0) {
      return json({ skipped: 'no_device' });
    }

    // 5. Vérifier les réglages
    const { data: settings } = await admin
      .from('user_settings')
      .select('user_id, push_notifications_enabled')
      .in('user_id', recipientIds);

    const disabledUsers = new Set(
      (settings ?? [])
        .filter((s) => s.push_notifications_enabled === false)
        .map((s) => s.user_id)
    );

    const validTokens = (devices ?? [])
      .filter((d) => !disabledUsers.has(d.user_id))
      .map((d) => d.token);

    if (validTokens.length === 0) {
      return json({ skipped: 'notifications_disabled' });
    }

    // 6. Contenu de la notification
    const { data: sender } = await admin
      .from('profiles')
      .select('display_name, username')
      .eq('id', message.sender_id)
      .maybeSingle();

    const senderName = sender?.display_name || sender?.username || 'Yacu';

    const title =
      conversation.type === 'group'
        ? conversation.name || 'Groupe'
        : senderName;

    // ✅ CORRECTION : Gérer les fichiers ET les audios
    const messagePreview =
      message.type === 'image'
        ? '📷 Photo'
        : message.type === 'file'
          ? `📎 Fichier : ${message.file_name ?? 'document'}`
          : message.type === 'audio'
            ? `🎤 Message vocal (${Math.round((message.audio_duration_ms ?? 0) / 1000)}s)`
            : String(message.content ?? '').slice(0, BODY_MAX_LENGTH);

    const body =
      conversation.type === 'group'
        ? `${senderName}: ${messagePreview}`
        : messagePreview;

    // 7. Envoyer les notifications
    const payloads = validTokens.map((token) => ({
      to: token,
      title,
      body,
      sound: 'default',
      priority: 'high',
      channelId: ANDROID_CHANNEL_ID,
      data: {
        type: 'message',
        conversationId: message.conversation_id,
        messageId: message.id,
      },
    }));

    const response = await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payloads),
    });

    const result = (await response.json()) as { data?: ExpoTicket[] };
    const tickets = result.data ?? [];

    // 8. Nettoyer les tokens invalides
    const invalid = tickets
      .map((ticket, index) => ({ ticket, token: validTokens[index] }))
      .filter(
        ({ ticket }) =>
          ticket.status === 'error' &&
          ticket.details?.error === 'DeviceNotRegistered',
      )
      .map(({ token }) => token);

    if (invalid.length > 0) {
      await admin.from('push_tokens').delete().in('token', invalid);
    }

    return json({
      sent: tickets.filter((t) => t.status === 'ok').length,
      group: conversation.type === 'group',
      recipients: recipientIds.length,
    });
  } catch (error) {
    console.error('send-push-notification failed:', error);
    return json({ error: 'push_failed' }, 500);
  }
});




