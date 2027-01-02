import { supabase } from '@/lib/supabase';

export type Message = {
  id: string;
  conversation_id: string;
  sender_id: string;
  type: 'text' | 'image' | 'file' | 'audio' | 'call_log';
  content: string | null;
  media_path: string | null;
  file_name: string | null;
  file_size: number | null;
  audio_duration_ms: number | null;
  audio_waveform: number[] | null;
  reply_to_id: string | null;
  call_id: string | null;
  created_at: string;
  edited_at: string | null;
  deleted_at: string | null;
};

/** Erreur métier des messages, porte un code stable pour les consommateurs. */
export class MessageError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'MessageError';
  }
}

export const MESSAGE_PAGE_SIZE = 30;
export const MESSAGE_MAX_LENGTH = 5000;

/** Durée pendant laquelle un message texte reste modifiable (identique à la fonction SQL). */
export const EDIT_WINDOW_MINUTES = 15;

const MESSAGE_COLUMNS =
  'id, conversation_id, sender_id, type, content, media_path, file_name, file_size, audio_duration_ms, audio_waveform, reply_to_id, call_id, created_at, edited_at, deleted_at';

/**
 * Charge une page de messages, du plus récent au plus ancien.
 * Les messages supprimés sont inclus (affichés comme « Message supprimé »).
 * `before` : date du plus ancien message déjà chargé (pagination).
 */
export async function getMessages(
  conversationId: string,
  before?: string,
  limit: number = MESSAGE_PAGE_SIZE
): Promise<Message[]> {
  let query = supabase
    .from('messages')
    .select(MESSAGE_COLUMNS)
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(limit);

  if (before) {
    query = query.lt('created_at', before);
  }

  const { data, error } = await query;

  if (error) throw new Error(error.message);

  return (data ?? []) as Message[];
}

/**
 * Insère un message. L'identifiant est fourni par le client :
 * un renvoi avec le même identifiant est sans effet (pas de doublon).
 */
async function insertMessage(
  id: string,
  row: Record<string, unknown>
): Promise<Message> {
  const { data, error } = await supabase
    .from('messages')
    .insert({ id, ...row })
    .select(MESSAGE_COLUMNS)
    .single();

  if (!error) return data as Message;

  // 23505 : le message a déjà été enregistré (réponse perdue lors d'un envoi précédent)
  if (error.code === '23505') {
    const { data: existing, error: fetchError } = await supabase
      .from('messages')
      .select(MESSAGE_COLUMNS)
      .eq('id', id)
      .single();

    if (fetchError) throw new Error(fetchError.message);

    return existing as Message;
  }

  throw new Error(error.message);
}

/** Envoie un message texte. */
export async function sendTextMessage(params: {
  id: string;
  conversationId: string;
  content: string;
  replyToId?: string;
}): Promise<Message> {
  const content = params.content.trim();

  if (!content) throw new MessageError('empty_message', 'Message cannot be empty.');
  if (content.length > MESSAGE_MAX_LENGTH)
    throw new MessageError('message_too_long', 'Message is too long.');

  const row: Record<string, unknown> = {
    conversation_id: params.conversationId,
    type: 'text',
    content,
  };

  if (params.replyToId) {
    row.reply_to_id = params.replyToId;
  }

  return insertMessage(params.id, row);
}

/** Enregistre un message image dont le fichier est déjà dans le stockage. */
export async function sendImageMessage(params: {
  id: string;
  conversationId: string;
  mediaPath: string;
  replyToId?: string;
}): Promise<Message> {
  const row: Record<string, unknown> = {
    conversation_id: params.conversationId,
    type: 'image',
    media_path: params.mediaPath,
  };

  if (params.replyToId) {
    row.reply_to_id = params.replyToId;
  }

  return insertMessage(params.id, row);
}

/** Enregistre un message fichier dont le fichier est déjà dans le stockage. */
export async function sendFileMessage(params: {
  id: string;
  conversationId: string;
  mediaPath: string;
  fileName: string;
  fileSize: number;
  replyToId?: string;
}): Promise<Message> {
  const row: Record<string, unknown> = {
    conversation_id: params.conversationId,
    type: 'file',
    media_path: params.mediaPath,
    file_name: params.fileName,
    file_size: params.fileSize,
  };

  if (params.replyToId) {
    row.reply_to_id = params.replyToId;
  }

  return insertMessage(params.id, row);
}

/** Enregistre un message vocal dont le fichier est déjà dans le stockage. */

/** Enregistre un message vocal dont le fichier est déjà dans le stockage. */
export async function sendAudioMessage(params: {
  id: string;
  conversationId: string;
  mediaPath: string;
  audioDurationMs: number;
  audioWaveform?: number[];
  replyToId?: string;
}): Promise<Message> {

  if (__DEV__) {
     
    console.log('[audio] sendAudioMessage - row:', {
      conversation_id: params.conversationId,
      type: 'audio',
      media_path: params.mediaPath,
      audio_duration_ms: params.audioDurationMs,
      audio_duration_ms_type: typeof params.audioDurationMs,
      content: null,
      file_name: null,
      file_size: null,
    });
  }

  // Vérifications avant insertion
  if (
    params.audioDurationMs === null ||
    params.audioDurationMs === undefined ||
    !Number.isFinite(params.audioDurationMs) ||
    params.audioDurationMs <= 0
  ) {
    throw new Error('Invalid audio duration.');
  }

  if (!params.mediaPath?.trim()) {
    throw new MessageError('missing_audio_path', 'Audio file path is missing.');
  }

  const row: Record<string, unknown> = {
    conversation_id: params.conversationId,
    type: 'audio',
    media_path: params.mediaPath,
    audio_duration_ms: params.audioDurationMs,
    content: null,
    file_name: null,
    file_size: null,
    call_id: null,
  };

  if (params.audioWaveform) {
    row.audio_waveform = params.audioWaveform.map((level) =>
      Math.round(level * 100)
    );
  }

  if (params.replyToId) {
    row.reply_to_id = params.replyToId;
  }

  try {
    const result = await insertMessage(params.id, row);

    if (__DEV__) {
       
      console.log('[audio] sendAudioMessage - OK:', result.id);
    }

    return result;
  } catch (e) {
    console.error('[audio] sendAudioMessage - FAILED:', e);
    throw e;
  }
}


/**
 * Modifie son propre message texte (fonction serveur : expéditeur uniquement,
 * dans la fenêtre de modification, hors blocage).
 */
export async function editMessage(params: {
  id: string;
  content: string;
}): Promise<Message> {
  const content = params.content.trim();

  if (!content) throw new MessageError('empty_message', 'Message cannot be empty.');
  if (content.length > MESSAGE_MAX_LENGTH)
    throw new MessageError('message_too_long', 'Message is too long.');

  const { data, error } = await supabase.rpc('edit_message', {
    p_message_id: params.id,
    p_content: content,
  });

  if (error) throw new Error(error.message);

  return data as Message;
}

/** Supprime son propre message (le contenu est effacé, une trace reste). */
export async function deleteMessage(id: string): Promise<Message> {
  const { data, error } = await supabase.rpc('delete_message', {
    p_message_id: id,
  });

  if (error) throw new Error(error.message);

  return data as Message;
}

/** Marque la conversation comme lue pour l'utilisateur connecté. */
export async function markConversationRead(conversationId: string): Promise<void> {
  const { error } = await supabase.rpc('mark_conversation_read', {
    p_conversation_id: conversationId,
  });

  if (error) throw new Error(error.message);
}

/**
 * Écoute les nouveaux messages ET les modifications / suppressions d'une conversation.
 * `onStatus` reçoit l'état de la connexion (SUBSCRIBED, CLOSED, CHANNEL_ERROR, TIMED_OUT).
 * Retourne une fonction de désabonnement.
 */
export function subscribeToConversationMessages(
  conversationId: string,
  handlers: {
    onInsert: (message: Message) => void;
    onUpdate?: (message: Message) => void;
    onStatus?: (status: string) => void;
  }
): () => void {
  const filter = `conversation_id=eq.${conversationId}`;

  const channel = supabase
    .channel(`chat:${conversationId}:${Date.now()}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'messages', filter },
      (payload) => handlers.onInsert(payload.new as unknown as Message)
    )
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'messages', filter },
      (payload) => handlers.onUpdate?.(payload.new as unknown as Message)
    )
    .subscribe((status) => handlers.onStatus?.(status));

  return () => {
    void supabase.removeChannel(channel);
  };
}

/**
 * Écoute tous les nouveaux messages visibles par l'utilisateur
 * (la RLS ne diffuse que ses conversations). Sert à rafraîchir la liste des chats.
 */
export function subscribeToMyMessages(onInsert: () => void): () => void {
  const channel = supabase
    .channel(`my-messages:${Date.now()}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'messages' },
      () => onInsert()
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}


