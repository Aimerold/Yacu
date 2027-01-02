import { createClient } from 'npm:@supabase/supabase-js@2';

/**
 * Edge Function : envoi des notifications push de messages.
 *
 * Appelée par le webhook Supabase `send_push_notification` (trigger sur
 * `messages` après insertion). Elle n'est pas consommée directement par le
 * client mobile.
 *
 * Contrat de réponse JSON :
 * - 200 skipped : { skipped: 'message_unavailable' | 'call_log' | 'conversation_unavailable' | 'no_recipients' | 'no_device' | 'notifications_disabled' }
 * - 200 envoyé   : { sent: number, failed: number, group: boolean, recipients: number }
 * - 500 erreur   : { error: 'server_misconfigured' | 'push_failed' }
 * - 401          : { error: 'unauthorized' }
 * - 400          : { error: 'bad_request' }
 *
 * Le champ `failed` a été ajouté pour refléter les notifications partiellement
 * échouées (erreurs Expo ou échec réseau d'un lot). Les consommateurs actuels du
 * webhook ne l'utilisent pas ; il est fourni à des fins d'observabilité.
 */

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

  let serviceKey = '';
  try {
    const secretKeys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>;
    serviceKey = secretKeys['default'] ?? '';
  } catch {
    console.error('send-push-notification: invalid SUPABASE_SECRET_KEYS');
  }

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
        ? conversation.name || 'Group'
        : senderName;

    // CORRECTION : Gérer les fichiers ET les audios
    const messagePreview =
      message.type === 'image'
        ? '📷 Photo'
        : message.type === 'file'
          ? `📎 File: ${message.file_name ?? 'document'}`
          : message.type === 'audio'
            ? `🎤 Voice message (${Math.round((message.audio_duration_ms ?? 0) / 1000)}s)`
            : String(message.content ?? '').slice(0, BODY_MAX_LENGTH);

    const body =
      conversation.type === 'group'
        ? `${senderName}: ${messagePreview}`
        : messagePreview;

    // 7. Envoyer les notifications par lots de 100 maximum.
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

    let sent = 0;
    let failed = 0;
    const invalidTokens: string[] = [];
    const BATCH_SIZE = 100;

    for (let i = 0; i < payloads.length; i += BATCH_SIZE) {
      const batch = payloads.slice(i, i + BATCH_SIZE);
      const batchTokens = validTokens.slice(i, i + BATCH_SIZE);

      try {
        const response = await fetch(EXPO_PUSH_URL, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(batch),
        });

        if (!response.ok) {
          failed += batch.length;
          console.error(
            `send-push-notification: Expo HTTP ${response.status}`
          );
          continue;
        }

        const result = (await response.json()) as {
          data?: ExpoTicket[];
          errors?: { message: string }[];
        };
        const tickets = result.data ?? [];

        for (const ticket of tickets) {
          if (ticket.status === 'error') {
            failed += 1;
          } else {
            sent += 1;
          }
        }

        if (result.errors && result.errors.length > 0) {
          failed += result.errors.length;
        }

        // 8. Nettoyer les tokens invalides
        const batchInvalid = tickets
          .map((ticket, index) => ({
            ticket,
            token: batchTokens[index],
          }))
          .filter(
            ({ ticket }) =>
              ticket.status === 'error' &&
              ticket.details?.error === 'DeviceNotRegistered'
          )
          .map(({ token }) => token);

        invalidTokens.push(...batchInvalid);
      } catch (fetchError) {
        failed += batch.length;
        console.error(
          'send-push-notification: batch fetch failed:',
          fetchError
        );
      }
    }

    if (invalidTokens.length > 0) {
      await admin.from('push_tokens').delete().in('token', invalidTokens);
    }

    return json({
      sent,
      failed,
      group: conversation.type === 'group',
      recipients: recipientIds.length,
    });
  } catch (error) {
    console.error('send-push-notification failed:', error);
    return json({ error: 'push_failed' }, 500);
  }
});




