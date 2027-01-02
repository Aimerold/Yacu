import * as DocumentPicker from 'expo-document-picker';
import { supabase } from '@/lib/supabase';

export const CHAT_FILES_BUCKET = 'chat-files';
export const FILE_MAX_BYTES = 10 * 1024 * 1024;

export const ALLOWED_FILE_TYPES: Record<string, string> = {
  'application/pdf': 'pdf',
  'text/plain': 'txt',
};

/** Erreur dont le message est destiné à l'utilisateur. */
export class FileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FileError';
    Object.setPrototypeOf(this, FileError.prototype);
  }
}

export type PreparedFile = {
  uri: string;
  name: string;
  size: number;
  mimeType: string;
  extension: string;
};

/** Ouvre le sélecteur de documents pour choisir un PDF ou un TXT. */
export async function pickChatFile(): Promise<PreparedFile | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: Object.keys(ALLOWED_FILE_TYPES),
    copyToCacheDirectory: true,
    multiple: false,
  });

  if (result.canceled || !result.assets[0]) return null;

  const asset = result.assets[0];

  const size = asset.size ?? 0;
  const mimeType = asset.mimeType ?? 'application/octet-stream';

  if (!Object.keys(ALLOWED_FILE_TYPES).includes(mimeType)) {
    throw new FileError('Only PDF and TXT files are allowed.');
  }

  if (size > FILE_MAX_BYTES) {
    throw new FileError('File is too large (10 MB maximum).');
  }

  if (size === 0) {
    throw new FileError('This file is empty.');
  }

  const extension = ALLOWED_FILE_TYPES[mimeType];
  const name = asset.name || `file.${extension}`;

  return {
    uri: asset.uri,
    name,
    size,
    mimeType,
    extension,
  };
}

/** Chemin de stockage : <conversation_id>/<sender_id>/<file_id>.<ext> */
export function buildChatFilePath(
  conversationId: string,
  userId: string,
  fileId: string,
  extension: string
): string {
  return `${conversationId}/${userId}/${fileId}.${extension}`;
}

/** Lit un fichier local et le retourne sous forme d'ArrayBuffer. */
export async function fileToArrayBuffer(uri: string): Promise<ArrayBuffer> {
  const response = await fetch(uri);

  if (!response.ok) {
    throw new FileError('Unable to read the file.');
  }

  return response.arrayBuffer();
}

/** Envoie le fichier dans le bucket privé. Un renvoi du même fichier est sans effet. */
export async function uploadChatFile(
  path: string,
  file: ArrayBuffer,
  contentType: string
): Promise<void> {
  const { error } = await supabase.storage
    .from(CHAT_FILES_BUCKET)
    .upload(path, file, {
      contentType,
      upsert: false,
    });

  if (!error) return;

  const message = error.message.toLowerCase();
  const statusCode = (error as { statusCode?: number }).statusCode;

  // Le fichier a déjà été envoyé lors d'une tentative précédente.
  if (
    statusCode === 409 ||
    message.includes('already exists') ||
    message.includes('duplicate')
  ) {
    return;
  }

  throw new Error(error.message);
}

const urlCache = new Map<string, { url: string; expiresAt: number }>();
const SIGNED_URL_TTL_SECONDS = 3600;
const CACHE_TTL_MS = 50 * 60 * 1000;

/** URL signée à durée limitée pour télécharger un fichier (mise en cache). */
export async function getSignedFileUrl(
  path: string,
  fileName?: string
): Promise<string> {
  const cached = urlCache.get(path);

  if (cached && cached.expiresAt > Date.now()) return cached.url;

  const options = fileName
    ? { download: fileName }
    : undefined;

  const { data, error } = await supabase.storage
    .from(CHAT_FILES_BUCKET)
    .createSignedUrl(path, SIGNED_URL_TTL_SECONDS, options);

  if (error || !data) {
    throw new Error(error?.message ?? 'File unavailable.');
  }

  urlCache.set(path, {
    url: data.signedUrl,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });

  return data.signedUrl;
}

/** Formate une taille en octets en chaîne lisible. */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Supprime un fichier du stockage (appelé après suppression du message). */
export async function removeChatFile(path: string): Promise<void> {
  const { error } = await supabase.storage
    .from(CHAT_FILES_BUCKET)
    .remove([path]);

  if (error) throw new Error(error.message);

  urlCache.delete(path);
}
