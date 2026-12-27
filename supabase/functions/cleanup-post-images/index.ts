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
    if (req.method !== 'POST') {
      return json({ error: 'method_not_allowed' }, 405);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const secretKeysRaw = Deno.env.get('SUPABASE_SECRET_KEYS');
    const webhookSecret = Deno.env.get('PUSH_WEBHOOK_SECRET');

    if (!supabaseUrl || !secretKeysRaw || !webhookSecret) {
      console.error('cleanup-post-images: configuration serveur incomplète');
      return json({ error: 'server_misconfigured' }, 500);
    }

    let secretKeys: Record<string, string>;
    try {
      secretKeys = JSON.parse(secretKeysRaw);
    } catch {
      console.error('cleanup-post-images: SUPABASE_SECRET_KEYS invalide');
      return json({ error: 'server_misconfigured' }, 500);
    }

    const serviceKey = secretKeys['default'];
    if (!serviceKey) {
      console.error('cleanup-post-images: clé service_role manquante');
      return json({ error: 'server_misconfigured' }, 500);
    }

    const supabase = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const providedSecret = req.headers.get('x-webhook-secret');
    if (!providedSecret || !safeEqual(providedSecret, webhookSecret)) {
      return json({ error: 'unauthorized' }, 401);
    }

    let removed = 0;
    let rounds = 0;
    const maxRounds = 5;

    while (rounds < maxRounds) {
      rounds += 1;

      const { data, error } = await supabase.rpc('get_orphan_post_images', {
        p_older_than: '24 hours',
        p_limit: 100,
      });

      if (error) {
        console.error('cleanup-post-images: get_orphan_post_images a échoué');
        return json({ error: 'cleanup_failed', removed }, 500);
      }

      const items = Array.isArray(data) ? data : [];
      if (items.length === 0) {
        break;
      }

      const names: string[] = [];
      for (const item of items) {
        if (item && typeof (item as { name?: unknown }).name === 'string') {
          names.push((item as { name: string }).name);
        }
      }

      if (names.length === 0) {
        break;
      }

      const { data: removeData, error: removeError } = await supabase.storage
        .from('post-images')
        .remove(names);

      if (removeError) {
        console.error('cleanup-post-images: suppression storage a échoué');
        return json({ error: 'storage_failed', removed }, 500);
      }

      const count = Array.isArray(removeData) ? removeData.length : 0;
      if (count === 0) {
        break;
      }

      removed += count;
      console.log(`cleanup-post-images: round ${rounds}, removed ${count}`);
    }

    console.log(`cleanup-post-images: finished, removed ${removed}, rounds ${rounds}`);
    return json({ removed, rounds });
  } catch (error) {
    console.error('cleanup-post-images: failed:', error);
    return json({ error: 'cleanup_failed' }, 500);
  }
});
