import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import { generateId } from '@/utils/id';

const PENDING_AUDIO_KEY_PREFIX = 'yacu.pending_audio:';
const PENDING_AUDIO_DIRECTORY = 'pending-audio';

export type PendingAudioMetadata = {
  audioId: string;
  uri: string;
  durationMs: number;
  size: number;
  extension: string;
  mimeType: string;
  waveform: number[];
  startedAt: string;
  replyToId?: string | null;
};

export function getPendingAudioDirectory(conversationId: string): string {
  return `${FileSystem.documentDirectory}${PENDING_AUDIO_DIRECTORY}/${conversationId}/`;
}

function getStorageKey(conversationId: string): string {
  return `${PENDING_AUDIO_KEY_PREFIX}${conversationId}`;
}

function getExtension(preparedUri: string): string {
  const match = preparedUri.match(/\.([a-z0-9]+)(?:\?.*)?$/i);
  return (match?.[1] ?? 'm4a').toLowerCase();
}

/** Sauvegarde un vocal en cours dans le système de fichiers et AsyncStorage. */
export async function savePendingAudio(
  conversationId: string,
  preparedUri: string,
  durationMs: number,
  size: number,
  waveform: number[],
  options: {
    replyToId?: string | null;
    mimeType?: string;
  } = {}
): Promise<PendingAudioMetadata> {
  const audioId = generateId();
  const extension = getExtension(preparedUri);
  const directory = getPendingAudioDirectory(conversationId);
  const targetUri = `${directory}${audioId}.${extension}`;

  const dirInfo = await FileSystem.getInfoAsync(directory);
  if (!dirInfo.exists) {
    await FileSystem.makeDirectoryAsync(directory, { intermediates: true });
  }

  const sourceInfo = await FileSystem.getInfoAsync(preparedUri);
  if (sourceInfo.exists) {
    await FileSystem.copyAsync({ from: preparedUri, to: targetUri });
  } else {
    throw new Error('Fichier audio source introuvable.');
  }

  const metadata: PendingAudioMetadata = {
    audioId,
    uri: targetUri,
    durationMs,
    size,
    extension,
    mimeType: options.mimeType ?? `audio/${extension === 'webm' ? 'webm' : 'mp4'}`,
    waveform,
    startedAt: new Date().toISOString(),
    replyToId: options.replyToId ?? null,
  };

  await AsyncStorage.setItem(
    getStorageKey(conversationId),
    JSON.stringify(metadata)
  );

  return metadata;
}

/** Retourne le vocal en cours pour une conversation, ou null. */
export async function getPendingAudio(
  conversationId: string
): Promise<PendingAudioMetadata | null> {
  const raw = await AsyncStorage.getItem(getStorageKey(conversationId));
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as PendingAudioMetadata;
    const fileInfo = await FileSystem.getInfoAsync(parsed.uri);
    if (!fileInfo.exists) {
      await AsyncStorage.removeItem(getStorageKey(conversationId));
      return null;
    }
    return parsed;
  } catch {
    await AsyncStorage.removeItem(getStorageKey(conversationId));
    return null;
  }
}

/** Supprime le vocal en cours d'une conversation (fichier + métadonnées). */
export async function deletePendingAudio(conversationId: string): Promise<void> {
  const metadata = await getPendingAudio(conversationId);
  if (metadata) {
    await FileSystem.deleteAsync(metadata.uri, { idempotent: true });
  }
  await AsyncStorage.removeItem(getStorageKey(conversationId));
}

/** Supprime tous les vocaux en cours (utile au logout ou nettoyage). */
export async function cleanupAllPendingAudios(): Promise<void> {
  const keys = await AsyncStorage.getAllKeys();
  const audioKeys = keys.filter((key) =>
    key.startsWith(PENDING_AUDIO_KEY_PREFIX)
  );

  for (const key of audioKeys) {
    try {
      const raw = await AsyncStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw) as PendingAudioMetadata;
        await FileSystem.deleteAsync(parsed.uri, { idempotent: true });
      }
    } catch {
      // Ignorer les entrées corrompues
    }
  }

  await AsyncStorage.multiRemove(audioKeys);
}
