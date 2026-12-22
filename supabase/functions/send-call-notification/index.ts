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

interface PushMessage {
  to: string;
  priority: 'high';
  contentAvailable: boolean;
  data: Record<string, string | null | undefined>;
  title?: string;
  body?: string;
  sound?: string;
  channelId?: string;
}

interface ExpoTicket {
  status: 'ok' | 'error';
  id?: string;
  message?: string;
  details?: { error?: string };
}

Deno.serve(async (req) => {
  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const secretKeysRaw = Deno.env.get('SUPABASE_SECRET_KEYS');
    const webhookSecret = Deno.env.get('PUSH_WEBHOOK_SECRET');
    // Mode data-only : affiche la notification full-screen intent via le
    // background task JS. Désactivé par défaut jusqu'à validation physique sur
    // Android ; l'ancien mécanisme de notification classique reste donc actif.
    const useDataOnly = Deno.env.get('USE_DATA_ONLY_CALL_NOTIFICATIONS') === 'true';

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

    const callMode = call.mode === 'video' ? 'video' : 'audio';
    const isGroupCall = call.type === 'group';

    // -------------------------------------------------------------------------
    // Appel privé : comportement inchangé.
    // -------------------------------------------------------------------------
    if (!isGroupCall) {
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

      const messages: PushMessage[] = tokens.map((item) => {
        const base = {
          to: item.token,
          priority: 'high' as const,
          contentAvailable: true,
          data: {
            type: 'incoming_call',
            callId: call.id,
            conversationId: call.conversation_id,
            callerName,
            callMode,
            presentationStyle: useDataOnly ? 'full_screen_intent' : 'standard',
          },
        };

        if (useDataOnly) {
          return base;
        }

        return {
          ...base,
          title: callerName,
          body: callMode === 'video' ? 'Appel vidéo entrant…' : 'Appel audio entrant…',
          sound: 'ringtone',
          channelId: 'calls',
        };
      });

      await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(messages),
      });

      return json({ sent: messages.length });
    }

    // -------------------------------------------------------------------------
    // Appel de groupe : notifier les membres invités.
    // -------------------------------------------------------------------------
    const { data: conversation } = await supabase
      .from('conversations')
      .select('name')
      .eq('id', call.conversation_id)
      .maybeSingle();

    const groupName = conversation?.name || 'Groupe';

    const { data: caller } = await supabase
      .from('profiles')
      .select('full_name, display_name, username')
      .eq('id', call.caller_id)
      .single();
    const callerName =
      caller?.full_name || caller?.display_name || caller?.username || 'Quelqu’un';

    const { data: invitees } = await supabase
      .from('call_participants')
      .select('user_id')
      .eq('call_id', call.id)
      .eq('status', 'invited');

    if (!invitees || invitees.length === 0) {
      return json({ skipped: 'no_invitees' });
    }

    let userIds = [...new Set(invitees.map((row) => row.user_id as string))];

    // Ne garder que les invités encore présents dans la conversation.
    const { data: members } = await supabase
      .from('conversation_members')
      .select('user_id')
      .eq('conversation_id', call.conversation_id)
      .in('user_id', userIds);

    const memberIds = new Set((members ?? []).map((m) => m.user_id as string));
    userIds = userIds.filter((id) => memberIds.has(id));

    if (userIds.length === 0) {
      return json({ skipped: 'no_members' });
    }

    // Exclure uniquement les utilisateurs ayant explicitement désactivé les pushes.
    const { data: disabledSettings } = await supabase
      .from('user_settings')
      .select('user_id')
      .in('user_id', userIds)
      .eq('push_notifications_enabled', false);

    const disabledUserIds = new Set(
      (disabledSettings ?? []).map((s) => s.user_id as string)
    );

    const targetUserIds = userIds.filter((id) => !disabledUserIds.has(id));

    if (targetUserIds.length === 0) {
      return json({ skipped: 'notifications_disabled' });
    }

    const { data: tokens } = await supabase
      .from('push_tokens')
      .select('token')
      .in('user_id', targetUserIds);

    if (!tokens || tokens.length === 0) {
      return json({ skipped: 'no_tokens' });
    }

    const body =
      callMode === 'video'
        ? `${callerName} lance un appel vidéo de groupe.`
        : `${callerName} lance un appel audio de groupe.`;

    const messages: PushMessage[] = tokens.map((item) => {
      const base = {
        to: item.token,
        priority: 'high' as const,
        contentAvailable: true,
        data: {
          type: 'incoming_call',
          callId: call.id,
          conversationId: call.conversation_id,
          callerName,
          callMode,
          callType: 'group',
          presentationStyle: useDataOnly ? 'full_screen_intent' : 'standard',
        },
      };

      if (useDataOnly) {
        return base;
      }

      return {
        ...base,
        title: groupName,
        body,
        sound: 'ringtone',
        channelId: 'calls',
      };
    });

    // Envoi par lots de 100 maximum.
    const batchSize = 100;
    let sent = 0;
    let failed = 0;

    for (let i = 0; i < messages.length; i += batchSize) {
      const batch = messages.slice(i, i + batchSize);

      const response = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(batch),
      });

      if (!response.ok) {
        failed += batch.length;
        console.error(`send-call-notification group batch failed: HTTP ${response.status}`);
        continue;
      }

      const result = (await response.json()) as { data?: ExpoTicket[]; errors?: { message: string }[] };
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
    }

    if (sent === 0) {
      return json({ sent, failed }, 500);
    }

    return json({ sent, failed });
  } catch (error) {
    console.error('send-call-notification failed:', error);
    return json({ error: 'push_failed' }, 500);
  }
});
