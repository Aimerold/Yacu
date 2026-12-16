import { useCallback, useEffect, useMemo, useRef } from 'react';
import {
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import {
  AudioError,
  createWaveformCollector,
  getRecordingOptions,
  requestAudioPermission,
  startRecording as startRecordingService,
  stopRecording as stopRecordingService,
  type PreparedAudio,
  type WaveformCollector,
} from '@/services/audio.service';

export type UseChatAudioRecorderResult = {
  isRecording: boolean;
  durationMs: number;
  startRecording: (
    onStarted?: () => void,
    onError?: (error: AudioError | Error) => void
  ) => Promise<void>;
  stopRecording: (
    onStopped?: (prepared: PreparedAudio, waveform: number[]) => void,
    onError?: (error: AudioError | Error) => void
  ) => Promise<void>;
  stopRecordingAndReturn: (
    onError?: (error: AudioError | Error) => void
  ) => Promise<{ prepared: PreparedAudio | null; waveform: number[] } | null>;
};

/**
 * Hook dédié à l'enregistrement des messages vocaux.
 * Gère l'initialisation du recorder, les permissions, le collecteur de waveform
 * et le nettoyage en cas de fermeture de l'écran pendant l'enregistrement.
 */
export function useChatAudioRecorder(
  notifyRecording: (recording: boolean) => void
): UseChatAudioRecorderResult {
  const recorderOptions = useMemo(() => getRecordingOptions(), []);
  const recorder = useAudioRecorder(recorderOptions);
  const recorderState = useAudioRecorderState(recorder);
  const waveformCollector = useRef<WaveformCollector>(
    createWaveformCollector()
  );

  useEffect(() => {
    return () => {
      if (recorderState.isRecording) {
        notifyRecording(false);
      }
    };
  }, [recorderState.isRecording, notifyRecording]);

  const startRecording: UseChatAudioRecorderResult['startRecording'] = async (
    onStarted,
    onError
  ) => {
    try {
      const granted = await requestAudioPermission();

      if (!granted) {
        onError?.(
          new AudioError(
            "Autorise l'accès au microphone dans les réglages de ton téléphone."
          )
        );
        return;
      }

      await startRecordingService(recorder);
      notifyRecording(true);
      waveformCollector.current.start(recorder);
      onStarted?.();
    } catch (e) {
      notifyRecording(false);
      onError?.(e instanceof Error ? e : new Error(String(e)));
    }
  };

  const stopRecording: UseChatAudioRecorderResult['stopRecording'] = async (
    onStopped,
    onError
  ) => {
    try {
      notifyRecording(false);
      const prepared = await stopRecordingService(recorder);
      const waveform = waveformCollector.current.stop();
      onStopped?.(prepared, waveform);
    } catch (e) {
      notifyRecording(false);
      onError?.(e instanceof Error ? e : new Error(String(e)));
    }
  };

  const stopRecordingAndReturn = useCallback(
    async (
      onError?: (error: AudioError | Error) => void
    ): Promise<{ prepared: PreparedAudio | null; waveform: number[] } | null> => {
      try {
        notifyRecording(false);
        const prepared = await stopRecordingService(recorder);
        const waveform = waveformCollector.current.stop();
        return { prepared, waveform };
      } catch (e) {
        notifyRecording(false);
        if (onError) onError(e instanceof Error ? e : new Error(String(e)));
        return null;
      }
    },
    [recorder, notifyRecording]
  );

  return {
    isRecording: recorderState.isRecording,
    durationMs: recorderState.durationMillis,
    startRecording,
    stopRecording,
    stopRecordingAndReturn,
  };
}
