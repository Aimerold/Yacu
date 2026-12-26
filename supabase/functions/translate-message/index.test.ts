// Tests Deno pour la Edge Function translate-message.
// Ils nécessitent Deno et ne sont pas exécutés par Jest.

import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

// Simuler Deno.env pour les tests
const originalEnvGet = Deno.env.get;
const env = new Map<string, string>([
  ['SUPABASE_URL', 'http://localhost:54321'],
  ['SUPABASE_ANON_KEY', 'anon-key'],
  ['SUPABASE_SERVICE_ROLE_KEY', 'service-key'],
  ['GOOGLE_CLOUD_TRANSLATION_API_KEY', 'google-key'],
]);

Deno.env.get = (name: string) => env.get(name) ?? originalEnvGet(name);

const AUTH_HEADER = 'Bearer fake-jwt';

// Mock fetch pour Google Translate et Supabase
const fetchCalls: Array<{ url: string; body: unknown }> = [];
const originalFetch = globalThis.fetch;

globalThis.fetch = async (
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> => {
  const url = input.toString();
  const body = init?.body ? JSON.parse(init.body as string) : null;
  fetchCalls.push({ url, body });

  if (url.includes('language/translate/v2/detect')) {
    return new Response(
      JSON.stringify({
        data: {
          detections: [[{ language: 'en', confidence: 0.99, isReliable: true }]],
        },
      }),
      { status: 200 }
    );
  }

  if (url.includes('language/translate/v2')) {
    return new Response(
      JSON.stringify({
        data: {
          translations: [
            {
              translatedText: 'Bonjour',
              detectedSourceLanguage: 'en',
            },
          ],
        },
      }),
      { status: 200 }
    );
  }

  return new Response(JSON.stringify({ error: 'unexpected' }), { status: 500 });
};

// Mock createClient de @supabase/supabase-js
const adminQueries: Array<{ table: string; filters: unknown[] }> = [];
const moduleCache: Record<string, unknown> = {};

function createMockAdmin() {
  let currentTable = '';
  let currentFilters: unknown[] = [];

  function buildQuery() {
    const chain = {
      from: (table: string) => {
        currentTable = table;
        currentFilters = [];
        return chain;
      },
      select: () => chain,
      eq: (_field: string, _value: unknown) => {
        currentFilters.push({ eq: [_field, _value] });
        return chain;
      },
      maybeSingle: () => {
        adminQueries.push({ table: currentTable, filters: [...currentFilters] });
        return Promise.resolve({ data: null, error: null });
      },
    };
    return chain;
  }

  return buildQuery();
}

Deno.test('translate-message : retourne une erreur pour un JWT manquant', async () => {
  const { handler } = await import('./index.ts?test=' + Date.now());
  const response = await handler(new Request('http://localhost', {
    method: 'POST',
    body: JSON.stringify({ message_id: crypto.randomUUID(), target_language: 'fr' }),
  }));

  assertEquals(response.status, 401);
});

Deno.test('translate-message : valide la langue cible', async () => {
  const { handler } = await import('./index.ts?test=' + Date.now());
  const response = await handler(new Request('http://localhost', {
    method: 'POST',
    headers: { Authorization: AUTH_HEADER },
    body: JSON.stringify({ message_id: crypto.randomUUID(), target_language: 'de' }),
  }));

  assertEquals(response.status, 400);
});

Deno.test('translate-message : accepte fr, en et es', async () => {
  for (const language of ['fr', 'en', 'es']) {
    const { handler } = await import('./index.ts?test=' + language + Date.now());
    const response = await handler(new Request('http://localhost', {
      method: 'POST',
      headers: { Authorization: AUTH_HEADER },
      body: JSON.stringify({
        message_id: '00000000-0000-0000-0000-000000000000',
        target_language: language,
      }),
    }));

    // Le message n'existe pas dans le mock, donc on attend 404
    assertEquals(response.status, 404);
  }
});

// Restaurer les globales après les tests
globalThis.fetch = originalFetch;
Deno.env.get = originalEnvGet;
