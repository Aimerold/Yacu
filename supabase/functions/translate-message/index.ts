import { createClient } from 'npm:@supabase/supabase-js@2';
import { detectLanguage, translateText } from './google-translate.ts';

const SUPPORTED_LANGUAGES = ['fr', 'en', 'es'] as const;
const MAX_TEXT_LENGTH = 5000;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type TranslationRow = {
  id: string;
  translated_text: string;
  source_language: string;
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function errorResponse(code: string, status: number): Response {
  return json({ error: code }, status);
}

function isValidUuid(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value
    )
  );
}

function isSupportedLanguage(value: unknown): value is string {
  return typeof value === 'string' && SUPPORTED_LANGUAGES.includes(value as never);
}

async function sha256Hex(text: string): Promise<string> {
  const encoder = new TextEncoder();
  const buffer = await crypto.subtle.digest('SHA-256', encoder.encode(text));
  const bytes = new Uint8Array(buffer);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function getAnonKey(): string {
  const plain = Deno.env.get('SUPABASE_ANON_KEY');
  if (plain) return plain;

  const map = Deno.env.get('SUPABASE_PUBLISHABLE_KEYS');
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

function getServiceRoleKey(): string {
  const plain = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (plain) return plain;

  const map = Deno.env.get('SUPABASE_SECRET_KEYS');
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

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (request.method !== 'POST') {
    return errorResponse('method_not_allowed', 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = getAnonKey();
  const serviceKey = getServiceRoleKey();

  if (!supabaseUrl || !anonKey || !serviceKey) {
    console.error('translate-message: configuration serveur incomplète');
    return errorResponse('server_misconfigured', 500);
  }

  // 1. Authentification de l'appelant via le JWT.
  const authorization = request.headers.get('Authorization');
  if (!authorization) {
    return errorResponse('unauthorized', 401);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData?.user) {
    return errorResponse('unauthorized', 401);
  }

  const userId = userData.user.id;

  // 2. Validation des entrées.
  let body: { message_id?: unknown; target_language?: unknown };
  try {
    body = await request.json();
  } catch {
    return errorResponse('bad_request', 400);
  }

  const messageId = body?.message_id;
  const targetLanguage = body?.target_language;

  if (!isValidUuid(messageId)) {
    return errorResponse('invalid_message_id', 400);
  }

  if (!isSupportedLanguage(targetLanguage)) {
    return errorResponse('unsupported_language', 400);
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    // 3. Récupération sécurisée du message.
    const { data: message } = await admin
      .from('messages')
      .select('id, conversation_id, type, content, deleted_at')
      .eq('id', messageId)
      .maybeSingle();

    if (!message) {
      return errorResponse('message_not_found', 404);
    }

    if (message.deleted_at) {
      return errorResponse('message_unavailable', 410);
    }

    if (message.type !== 'text') {
      return errorResponse('unsupported_message_type', 422);
    }

    const content = message.content?.trim() ?? '';
    if (content.length === 0) {
      return errorResponse('empty_message', 422);
    }
    if (content.length > MAX_TEXT_LENGTH) {
      return errorResponse('message_too_long', 422);
    }

    // 4. Vérification de l'appartenance à la conversation.
    const { data: membership } = await admin
      .from('conversation_members')
      .select('user_id')
      .eq('conversation_id', message.conversation_id)
      .eq('user_id', userId)
      .maybeSingle();

    if (!membership) {
      return errorResponse('forbidden', 403);
    }

    // 5. Cache local par hash de contenu.
    const contentHash = await sha256Hex(content);

    const { data: cached } = await admin
      .from('message_translations')
      .select('id, translated_text, source_language')
      .eq('message_id', messageId)
      .eq('target_language', targetLanguage)
      .eq('source_content_hash', contentHash)
      .maybeSingle();

    if (cached) {
      return json({
        translated_text: cached.translated_text,
        source_language: cached.source_language,
        cached: true,
      });
    }

    // 6. Détection de la langue source.
    const detected = await detectLanguage(content);

    let translatedText: string;
    let sourceLanguage: string = detected.language;

    // 7. Si la langue source est identique à la cible, on renvoie le texte original.
    if (sourceLanguage === targetLanguage) {
      translatedText = content;
    } else {
      const translation = await translateText(content, targetLanguage);
      translatedText = translation.translatedText;
      sourceLanguage = translation.detectedSourceLanguage ?? sourceLanguage;
    }

    // 8. Persistance sécurisée (conflit = autre requête concurrente).
    const { error: insertError } = await admin
      .from('message_translations')
      .insert(
        {
          message_id: messageId,
          target_language: targetLanguage,
          source_language: sourceLanguage,
          translated_text: translatedText,
          source_content_hash: contentHash,
          provider: 'google_nmt',
        },
        { ignoreDuplicates: true }
      );

    if (insertError) {
      console.error('translate-message: cache persistence failed:', insertError.message);
    }

    return json({
      translated_text: translatedText,
      source_language: sourceLanguage,
      cached: false,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    if (message.includes('AbortError') || message.includes('aborted')) {
      return errorResponse('translation_timeout', 504);
    }
    if (message.includes('google_translate_not_configured')) {
      return errorResponse('server_misconfigured', 500);
    }

    console.error('translate-message failed:', message);
    return errorResponse('translation_failed', 502);
  }
});
