import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  formatAudioDuration,
  getSignedAudioUrl,
  useChatAudioPlayer,
} from '@/services/audio.service';

type Props = {
  mediaPath: string | null;
  localUri?: string;
  durationMs: number;
  waveform?: number[] | null;
  mine: boolean;
  onLongPress?: () => void;
};

export default function AudioMessage({
  mediaPath,
  localUri,
  durationMs,
  waveform,
  mine,
  onLongPress,
}: Props) {
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(!localUri && !!mediaPath);

  const uri = localUri ?? signedUrl;
  const { toggle, isPlaying, currentTime, duration } = useChatAudioPlayer(uri);

  useEffect(() => {
    if (localUri || !mediaPath) return;

    let active = true;

    getSignedAudioUrl(mediaPath)
      .then((url) => {
        if (active) {
          setSignedUrl(url);
          setFailed(false);
        }
      })
      .catch(() => {
        if (active) setFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [mediaPath, localUri]);

  const playerDurationMs = duration > 0 ? Math.round(duration * 1000) : 0;
  const totalMs = playerDurationMs || durationMs;
  const currentMs = Math.round(currentTime * 1000);

  const displayedMs = isPlaying ? currentMs : totalMs;
  const progressRatio =
    totalMs > 0 ? Math.min(1, Math.max(0, currentMs / totalMs)) : 0;

  const primaryColor = mine ? '#081426' : '#FF8A32';

  if (failed) {
    return <AudioMessagePlaceholder kind="error" mine={mine} />;
  }

  if (loading || !uri) {
    return <AudioMessagePlaceholder kind="loading" mine={mine} />;
  }

  return (
    <Pressable
      onLongPress={onLongPress}
      delayLongPress={350}
      style={styles.container}
    >
      <Pressable onPress={toggle} hitSlop={8}>
        <Ionicons
          name={isPlaying ? 'pause' : 'play'}
          size={28}
          color={primaryColor}
        />
      </Pressable>

      <View style={styles.waveformBlock}>
        {waveform && waveform.length > 0 ? (
          <AudioWaveform bars={waveform} progress={progressRatio} mine={mine} />
        ) : (
          <AudioProgressBar progress={progressRatio} mine={mine} />
        )}
      </View>

      <Text style={[styles.duration, { color: primaryColor }]}>
        {formatAudioDuration(displayedMs)}
      </Text>
    </Pressable>
  );
}

function AudioProgressBar({
  progress,
  mine,
}: {
  progress: number;
  mine: boolean;
}) {
  return (
    <View style={styles.progressTrack}>
      <View
        style={[
          styles.progressFill,
          mine ? styles.progressFillMine : styles.progressFillTheirs,
          { width: `${progress * 100}%` },
        ]}
      />
    </View>
  );
}

const MAX_WAVEFORM_BARS = 32;

function AudioWaveform({
  bars,
  progress,
  mine,
}: {
  bars: number[];
  progress: number;
  mine: boolean;
}) {
  // On limite le nombre de barres pour qu'elles tiennent toujours dans la bulle.
  const displayedBars = bars.slice(0, MAX_WAVEFORM_BARS);
  const filledBars = Math.floor(progress * displayedBars.length);

  return (
    <View style={styles.waveformRow}>
      {displayedBars.map((height, index) => (
        <View
          key={index}
          style={[
            styles.waveformBar,
            {
              height: Math.max(3, Math.min(32, height)),
              backgroundColor:
                index < filledBars
                  ? mine
                    ? '#081426'
                    : '#FF8A32'
                  : mine
                    ? 'rgba(8,20,38,0.35)'
                    : 'rgba(255,138,50,0.35)',
            },
          ]}
        />
      ))}
    </View>
  );
}

function AudioMessagePlaceholder({
  kind,
  mine,
}: {
  kind: 'loading' | 'error';
  mine: boolean;
}) {
  return (
    <View style={styles.container}>
      <Ionicons
        name={kind === 'error' ? 'alert-circle-outline' : 'mic'}
        size={28}
        color={mine ? '#081426' : '#FF8A32'}
      />

      <View style={styles.waveformBlock}>
        <View style={styles.progressTrack}>
          {kind === 'loading' ? (
            <ActivityIndicator color={mine ? '#081426' : '#FF8A32'} />
          ) : (
            <Text style={[styles.placeholderText, { color: mine ? '#081426' : '#FF8A32' }]}>
              Voice message unavailable
            </Text>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minWidth: 160,
    maxWidth: '100%',
    flexShrink: 1,
  },
  waveformBlock: {
    flex: 1,
    height: 36,
    justifyContent: 'center',
    overflow: 'hidden',
    minWidth: 0,
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(0,0,0,0.15)',
    overflow: 'hidden',
    justifyContent: 'center',
  },
  progressFill: {
    ...StyleSheet.absoluteFill,
    borderRadius: 3,
  },
  progressFillMine: {
    backgroundColor: '#081426',
  },
  progressFillTheirs: {
    backgroundColor: '#FF8A32',
  },
  waveformRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: 2,
    width: '100%',
  },
  waveformBar: {
    flex: 1,
    borderRadius: 2,
    maxWidth: 6,
  },
  duration: {
    fontSize: 12,
    fontWeight: '600',
    minWidth: 38,
    textAlign: 'right',
  },
  placeholderText: {
    fontSize: 12,
    textAlign: 'center',
  },
});
