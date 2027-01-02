

import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

type AdminClient = ReturnType<typeof createClient>;

type BucketCleanupResult = {
  bucket: string;
  removed: number;
  error?: string;
};

const CHAT_IMAGES_BUCKET = 'chat-images';
const CHAT_AUDIO_BUCKET = 'chat-audio';
const CHAT_FILES_BUCKET = 'chat-files';
const AVATARS_BUCKET = 'avatars';
const GROUP_AVATARS_BUCKET = 'group-avatars';
const PAGE = 100;

function isBucketNotFoundError(error: { message?: string }): boolean {
  const message = error.message?.toLowerCase() ?? '';
  return message.includes('bucket not found') || message.includes('not found');
}

function isObjectNotFoundError(error: { message?: string }): boolean {
  const message = error.message?.toLowerCase() ?? '';
  return message.includes('object not found') || message.includes('not found');
}

/** Supprime tous les fichiers situés sous un préfixe d'un bucket, avec pagination. */
async function removeFilesInPrefix(
  admin: AdminClient,
  bucket: string,
  prefix: string,
): Promise<number> {
  let removed = 0;

  while (true) {
    const { data, error } = await admin.storage
      .from(bucket)
      .list(prefix, { limit: PAGE });

    if (error) {
      if (isBucketNotFoundError(error)) {
        console.log(`delete-account: bucket ${bucket} introuvable, ignoré`);
        return removed;
      }
      throw new Error(error.message);
    }

    const files = (data ?? []).filter((entry) => entry.id !== null);

    if (files.length === 0) return removed;

    const { error: removeError } = await admin.storage.from(bucket).remove(
      files.map((file) => `${prefix}/${file.name}`)
    );

    if (removeError) throw new Error(removeError.message);

    removed += files.length;

    if (files.length < PAGE) return removed;
  }
}

/** Supprime les fichiers d'un bucket de conversation envoyés par l'utilisateur. */
async function removeUserChatFiles(
  admin: AdminClient,
  bucket: string,
  conversationId: string,
  userId: string,
): Promise<number> {
  return removeFilesInPrefix(admin, bucket, `${conversationId}/${userId}`);
}

/** Supprime la photo de profil de l'utilisateur. */
async function removeUserAvatar(
  admin: AdminClient,
  userId: string,
): Promise<number> {
  return removeFilesInPrefix(admin, AVATARS_BUCKET, userId);
}

/** Supprime les avatars de groupe créés par l'utilisateur. */
async function removeUserGroupAvatars(
  admin: AdminClient,
  userId: string,
): Promise<number> {
  const { data: groups, error } = await admin
    .from('conversations')
    .select('id')
    .eq('type', 'group')
    .eq('created_by', userId);

  if (error) throw new Error(error.message);

  const paths = (groups ?? []).map((group) => `${group.id}.jpg`);

  if (paths.length === 0) return 0;

  const { data: removedObjects, error: removeError } = await admin.storage
    .from(GROUP_AVATARS_BUCKET)
    .remove(paths);

  if (removeError) {
    if (isBucketNotFoundError(removeError)) {
      console.log(
        `delete-account: bucket ${GROUP_AVATARS_BUCKET} introuvable, ignoré`
      );
      return 0;
    }
    // Si tous les objets sont absents, Supabase peut retourner une erreur globale.
    // On considère ce cas comme "0 fichiers supprimés" plutôt que d'échouer.
    if (isObjectNotFoundError(removeError)) {
      return 0;
    }
    throw new Error(removeError.message);
  }

  return (removedObjects ?? []).filter(
    (entry) => entry.error === undefined || entry.error === null
  ).length;
}

/** Nettoie tous les buckets contenant les fichiers de l'utilisateur. */
async function removeUserFiles(
  admin: AdminClient,
  userId: string,
): Promise<BucketCleanupResult[]> {
  const { data: memberships, error: membershipsError } = await admin
    .from('conversation_members')
    .select('conversation_id')
    .eq('user_id', userId);

  if (membershipsError) throw new Error(membershipsError.message);

  const conversationIds = (memberships ?? []).map((m) => m.conversation_id);
  const results: BucketCleanupResult[] = [];

  // Buckets de conversation : on ne supprime que les fichiers envoyés par
  // l'utilisateur, sous le préfixe <conversation_id>/<user_id>/.
  for (const bucket of [CHAT_IMAGES_BUCKET, CHAT_AUDIO_BUCKET, CHAT_FILES_BUCKET]) {
    try {
      let removed = 0;
      for (const conversationId of conversationIds) {
        removed += await removeUserChatFiles(
          admin,
          bucket,
          conversationId,
          userId
        );
      }
      results.push({ bucket, removed });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      console.error(`delete-account: échec nettoyage ${bucket}:`, message);
      results.push({ bucket, removed: 0, error: message });
    }
  }

  // Photo de profil.
  try {
    const removed = await removeUserAvatar(admin, userId);
    results.push({ bucket: AVATARS_BUCKET, removed });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error(`delete-account: échec nettoyage ${AVATARS_BUCKET}:`, message);
    results.push({ bucket: AVATARS_BUCKET, removed: 0, error: message });
  }

  // Avatars de groupe créés par l'utilisateur.
  try {
    const removed = await removeUserGroupAvatars(admin, userId);
    results.push({ bucket: GROUP_AVATARS_BUCKET, removed });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error(
      `delete-account: échec nettoyage ${GROUP_AVATARS_BUCKET}:`,
      message
    );
    results.push({ bucket: GROUP_AVATARS_BUCKET, removed: 0, error: message });
  }

  return results;
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (request.method !== 'POST') {
    return json({ error: 'method_not_allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');

  let anonKey = '';
  let serviceKey = '';

  try {
    const publishableKeys = JSON.parse(
      Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') ?? '{}'
    );
    anonKey = publishableKeys['default'] ?? '';

    const secretKeys = JSON.parse(
      Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}'
    );
    serviceKey = secretKeys['default'] ?? '';
  } catch {
    console.error('delete-account: invalid key configuration');
    return json({ error: 'server_misconfigured' }, 500);
  }

  if (!supabaseUrl || !anonKey || !serviceKey) {
    console.error('delete-account: configuration serveur incomplète');
    return json({ error: 'server_misconfigured' }, 500);
  }

  const authorization = request.headers.get('Authorization');

  if (!authorization) {
    return json({ error: 'unauthorized' }, 401);
  }

  // 1. Identité de l'appelant, issue du jeton (jamais du corps de la requête)
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userData, error: userError } = await userClient.auth.getUser();

  if (userError || !userData.user || !userData.user.email) {
    return json({ error: 'unauthorized' }, 401);
  }

  const user = userData.user;

  // 2. Confirmation par mot de passe, vérifiée ici
  let password = '';

  try {
    const body = await request.json();
    password = typeof body?.password === 'string' ? body.password : '';
  } catch {
    return json({ error: 'bad_request' }, 400);
  }

  if (!password) {
    return json({ error: 'invalid_password' }, 403);
  }

  // Client séparé : la vérification ne touche pas à la session de l'appelant
  const verifier = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { error: passwordError } = await verifier.auth.signInWithPassword({
    email: user.email,
    password,
  });

  if (passwordError) {
    return json({ error: 'invalid_password' }, 403);
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    // 3. Fichiers de l'utilisateur dans tous les buckets de stockage.
    const cleanupResults = await removeUserFiles(admin, user.id);
    for (const result of cleanupResults) {
      if (result.error) {
        console.error(
          `delete-account: ${result.bucket}: ${result.removed} fichiers supprimés, erreur: ${result.error}`
        );
      } else {
        console.log(
          `delete-account: ${result.bucket}: ${result.removed} fichiers supprimés`
        );
      }
    }

    // 4. Jetons de notification
    const { error: tokensError } = await admin
      .from('push_tokens')
      .delete()
      .eq('user_id', user.id);

    if (tokensError) {
      console.error(
        'delete-account: jetons non supprimés:',
        tokensError.message,
      );
    }

    // 5. Compte d'authentification supprimé en premier. La table profiles
    //    référence auth.users avec ON DELETE CASCADE, donc le profil est
    //    nettoyé automatiquement ; la suppression explicite ci-dessous est
    //    une redondance défensive.
    const { error: authError } = await admin.auth.admin.deleteUser(user.id);

    if (authError) throw new Error(authError.message);

    // 6. Profil : supprime en cascade conversations, messages, blocages,
    //    signalements, amitiés, réglages et présence
    const { error: profileError } = await admin
      .from('profiles')
      .delete()
      .eq('id', user.id);

    if (profileError) throw new Error(profileError.message);

    return json({ ok: true, cleanup: cleanupResults });
  } catch (e) {
    console.error('delete-account failed:', e);
    return json({ error: 'deletion_failed' }, 500);
  }
});
