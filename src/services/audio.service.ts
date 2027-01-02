import {
  AudioModule,
  RecordingPresets,
  useAudioPlayer,
  useAudioPlayerStatus,
  type AudioRecorder
} from 'expo-audio';
import { Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

export const CHAT_AUDIO_BUCKET = 'chat-audio';
export const AUDIO_MAX_BYTES = 5 * 1024 * 1024;
export const AUDIO_MAX_DURATION_MS = 5 * 60 * 1000;

/** Erreur dont le message est destiné à l'utilisateur. */
export class AudioError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AudioError';
    Object.setPrototypeOf(this, AudioError.prototype);
  }
}

export type PreparedAudio = {
  uri: string;
  durationMs: number;
  size: number;
  extension: string;
  mimeType: string;
  waveform?: number[];
};

const SIGNED_URL_TTL_SECONDS = 3600;
const CACHE_TTL_MS = 50 * 60 * 1000;

/** Demande ou vérifie la permission d'accès au microphone. */
export async function requestAudioPermission(): Promise<boolean> {
  const initial = await AudioModule.getRecordingPermissionsAsync();

  if (initial.granted) return true;

  const requested = await AudioModule.requestRecordingPermissionsAsync();
  return requested.granted;
}

/** Configure la session audio pour l'enregistrement. */
export async function configureAudioModeForRecording(): Promise<void> {
  await AudioModule.setAudioModeAsync({
    allowsRecording: true,
    playsInSilentMode: true,
  });
}

/** Options d'enregistrement par plateforme (m4a mobile, webm web). */
export function getRecordingOptions() {
  if (Platform.OS === 'web') {
    return { ...RecordingPresets.HIGH_QUALITY, extension: '.webm' };
  }

  return RecordingPresets.HIGH_QUALITY;
}

/** Démarre l'enregistrement à partir d'un recorder préparé. */
export async function startRecording(recorder: AudioRecorder): Promise<void> {
  await configureAudioModeForRecording();
  await recorder.prepareToRecordAsync();
  recorder.record();
}

/** Arrête l'enregistrement et retourne les métadonnées du fichier. */
export async function stopRecording(recorder: AudioRecorder): Promise<PreparedAudio> {
  // ✅ Lire la durée AVANT d'arrêter (currentTime est remis à 0 après stop)
  const durationMs = Math.round(recorder.currentTime * 1000);

  await recorder.stop();

  const uri = recorder.uri;

  if (__DEV__) {
     
    console.log('[audio] stopRecording - uri:', uri, 'durationMs:', durationMs);
  }

  if (!uri) {
    throw new AudioError('No recording available.');
  }

  const info = await fetchAudioInfo(uri);

  if (__DEV__) {
     
    console.log(
      '[audio] stopRecording - prepared:',
      { size: info.size, mimeType: info.mimeType, extension: info.extension }
    );
  }

  return {
    ...info,
    durationMs, // ✅ Utiliser la durée capturée avant stop
  };
}

/** Extrait l'extension et le mime type d'une URI audio. */
function getAudioExtensionAndMimeType(uri: string): {
  extension: string;
  mimeType: string;
} {
  const match = uri.match(/\.([a-z0-9]+)(?:\?.*)?$/i);
  const extension = (match?.[1] ?? 'm4a').toLowerCase();

  const mimeTypes: Record<string, string> = {
    m4a: 'audio/mp4',
    mp4: 'audio/mp4',
    aac: 'audio/aac',
    mp3: 'audio/mpeg',
    webm: 'audio/webm',
  };

  return { extension, mimeType: mimeTypes[extension] ?? 'audio/mp4' };
}

/** Lit un fichier audio local et retourne ses métadonnées. */
export async function fetchAudioInfo(uri: string): Promise<PreparedAudio> {
  const response = await fetch(uri);

  if (__DEV__) {
     
    console.log('[audio] fetchAudioInfo - uri:', uri, 'response.ok:', response.ok);
  }

  if (!response.ok) {
    throw new AudioError('Unable to play the voice message.');
  }

  const blob = await response.blob();
  const size = blob.size;
  const { extension, mimeType } = getAudioExtensionAndMimeType(uri);

  if (__DEV__) {
     
    console.log('[audio] fetchAudioInfo - size:', size, 'mimeType:', mimeType, 'extension:', extension);
  }

  if (size > AUDIO_MAX_BYTES) {
    throw new AudioError('Voice message is too long (5 MB maximum).');
  }

  return {
    uri,
    durationMs: 0,
    size,
    extension,
    mimeType,
  };
}

/** Lit un fichier local et le retourne sous forme d'ArrayBuffer. */
export async function audioToArrayBuffer(uri: string): Promise<ArrayBuffer> {
  const response = await fetch(uri);

  if (__DEV__) {
     
    console.log('[audio] audioToArrayBuffer - uri:', uri, 'response.ok:', response.ok);
  }

  if (!response.ok) {
    throw new AudioError('Unable to play the voice message.');
  }

  const buffer = await response.arrayBuffer();

  if (__DEV__) {
     
    console.log('[audio] audioToArrayBuffer - byteLength:', buffer.byteLength);
  }

  return buffer;
}

/** Chemin de stockage : <conversation_id>/<sender_id>/<audio_id>.<ext> */
export function buildChatAudioPath(
  conversationId: string,
  userId: string,
  audioId: string,
  extension: string
): string {
  return `${conversationId}/${userId}/${audioId}.${extension}`;
}

/** Envoie le vocal dans le bucket privé. Un renvoi du même fichier est sans effet. */
export async function uploadChatAudio(
  path: string,
  file: ArrayBuffer,
  contentType: string
): Promise<void> {
  if (__DEV__) {
     
    console.log(
      '[audio] uploadChatAudio - path:', path,
      'contentType:', contentType,
      'size:', file.byteLength
    );
  }

  const { error } = await supabase.storage
    .from(CHAT_AUDIO_BUCKET)
    .upload(path, file, {
      contentType,
      upsert: false,
    });

  if (!error) {
    if (__DEV__) {
       
      console.log('[audio] uploadChatAudio - OK');
    }
    return;
  }

  console.warn('[audio] uploadChatAudio - error:', error.message);

  const message = error.message.toLowerCase();
  const statusCode = (error as { statusCode?: number }).statusCode;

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

/** URL signée à durée limitée pour lire un vocal (mise en cache). */
export async function getSignedAudioUrl(path: string): Promise<string> {
  const cached = urlCache.get(path);

  if (cached && cached.expiresAt > Date.now()) return cached.url;

  const { data, error } = await supabase.storage
    .from(CHAT_AUDIO_BUCKET)
    .createSignedUrl(path, SIGNED_URL_TTL_SECONDS);

  if (error || !data) {
    throw new Error(error?.message ?? 'Voice message unavailable.');
  }

  urlCache.set(path, {
    url: data.signedUrl,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });

  return data.signedUrl;
}

/** Supprime un vocal du stockage (appelé après suppression du message). */
export async function removeChatAudio(path: string): Promise<void> {
  const { error } = await supabase.storage
    .from(CHAT_AUDIO_BUCKET)
    .remove([path]);

  if (error) throw new Error(error.message);

  urlCache.delete(path);
}

/** Formate une durée en millisecondes en mm:ss. */
export function formatAudioDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

/** Hook de lecture pour un message vocal. */
export function useChatAudioPlayer(uri: string | null) {
  const player = useAudioPlayer(uri);
  const status = useAudioPlayerStatus(player);

  function toggle() {
    if (!player) return;

    if (status?.playing) {
      player.pause();
    } else {
      player.play();
    }
  }

  function seekToRatio(ratio: number) {
    if (!player || !status?.duration) return;

    const target = Math.max(
      0,
      Math.min(status.duration, status.duration * ratio)
    );

    void player.seekTo(target);
  }

  return {
    player,
    status,
    toggle,
    seekToRatio,
    isPlaying: status?.playing ?? false,
    currentTime: status?.currentTime ?? 0,
    duration: status?.duration ?? 0,
  };
}

// ============================================================================
// WAVEFORM COLLECTOR
// ============================================================================

export type WaveformCollector = {
  start: (recorder: AudioRecorder) => void;
  stop: () => number[];
  reset: () => void;
  getLevels: () => number[];
};

/**
 * Crée un collecteur de niveaux audio pour générer une waveform.
 * Utilise le `metering` de l'enregistreur (si disponible) pour collecter
 * des niveaux normalisés entre 0 et 1.
 *
 * Exemple d'utilisation :
 * ```ts
 * const collector = createWaveformCollector();
 * collector.start(recorder);
 * // ... enregistrement ...
 * const levels = collector.stop();
 * // levels = [0.1, 0.5, 0.8, ...]
 * ```
 */
export function createWaveformCollector(
  intervalMs = 100
): WaveformCollector {
  let levels: number[] = [];
  let timer: ReturnType<typeof setInterval> | null = null;

  function start(recorder: AudioRecorder) {
    // Réinitialiser les niveaux
    levels = [];

    // Arrêter un éventuel timer existant
    if (timer) clearInterval(timer);

    timer = setInterval(() => {
      try {
        // `metering` est en dB, généralement entre -50 et 0
        // (0 = volume max, -50 = silence)
        const metering = (recorder as unknown as { metering?: number })
          .metering;

        if (typeof metering !== 'number') {
          // Si `metering` n'est pas disponible, on pousse une valeur par défaut
          levels.push(0.3);
          return;
        }

        // Normaliser entre 0 et 1
        const level = Math.max(0, Math.min(1, (metering + 50) / 50));
        levels.push(level);
      } catch {
        // Ignorer les erreurs de lecture du metering
        levels.push(0.3);
      }
    }, intervalMs);
  }

  function stop(): number[] {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    return levels;
  }

  function reset() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    levels = [];
  }

  function getLevels(): number[] {
    return levels;
  }

  return { start, stop, reset, getLevels };
}




