import {
  createAudioPlayer,
  type AudioPlayer,
} from 'expo-audio';
import {
  useCallback,
  useEffect,
  useRef,
} from 'react';

export type UseCallRingtoneOptions = {
  isCaller: boolean | null;
  callStatus: string | null;
};

/**
 * Gère la sonnerie / ringback pendant un appel.
 * Joue une boucle sonore tant que l'appel est en sonnerie.
 */
export function useCallRingtone({
  isCaller,
  callStatus,
}: UseCallRingtoneOptions) {
  const playerRef = useRef<AudioPlayer | null>(null);
  const playingRef = useRef(false);

  const stop = useCallback(() => {
    const player = playerRef.current;
    if (!player || !playingRef.current) return;

    try {
      player.pause();
    } catch {
      // Ignorer les erreurs de pause.
    }
    playingRef.current = false;
  }, []);

  useEffect(() => {
    if (isCaller === null) return;

    const source = isCaller
      ? require('@/assets/sounds/ringback.mp3')
      : require('@/assets/sounds/ringtone.mp3');

    stop();
    playerRef.current?.remove();

    const player = createAudioPlayer(source);
    player.loop = true;
    playerRef.current = player;

    return () => {
      player.pause();
      player.remove();
    };
  }, [isCaller, stop]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;

    const ringing = callStatus === 'ringing';

    if (!ringing) {
      stop();
      return;
    }

    if (!playingRef.current) {
      player.play();
      playingRef.current = true;
    }
  }, [callStatus, stop]);

  useEffect(() => {
    return () => {
      stop();
      playerRef.current?.remove();
      playerRef.current = null;
    };
  }, [stop]);

  return { stop };
}
