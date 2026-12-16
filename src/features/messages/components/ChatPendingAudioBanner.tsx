import { Ionicons } from '@expo/vector-icons';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useCallback } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { formatAudioDuration } from '@/services/audio.service';
import { colors } from '@/theme/tokens';

type Props = {
  uri: string;
  durationMs: number;
  onDelete: () => void;
  onSend: () => void;
  disabled?: boolean;
};

export default function ChatPendingAudioBanner({
  uri,
  durationMs,
  onDelete,
  onSend,
  disabled = false,
}: Props) {
  const player = useAudioPlayer(uri);
  const status = useAudioPlayerStatus(player);

  const togglePlayback = useCallback(() => {
    if (!player) return;
    if (status?.playing) {
      player.pause();
    } else {
      void player.play();
    }
  }, [player, status?.playing]);

  const label = `Message vocal non envoyé · ${formatAudioDuration(durationMs)}`;

  return (
    <View style={styles.banner}>
      <Ionicons name="mic" size={18} color={colors.accent} />

      <View style={styles.text}>
        <Text style={styles.title}>{label}</Text>
      </View>

      <Pressable
        onPress={togglePlayback}
        disabled={!player || disabled}
        hitSlop={8}
        accessibilityLabel="Écouter le message vocal"
        style={styles.iconButton}
      >
        {status?.playing ? (
          <Ionicons name="pause" size={20} color="#FFFFFF" />
        ) : (
          <Ionicons name="play" size={20} color="#FFFFFF" />
        )}
      </Pressable>

      <Pressable
        onPress={onDelete}
        disabled={disabled}
        hitSlop={8}
        accessibilityLabel="Supprimer le message vocal"
        style={styles.iconButton}
      >
        <Ionicons name="trash-outline" size={20} color="#EF4444" />
      </Pressable>

      <Pressable
        onPress={onSend}
        disabled={disabled}
        hitSlop={8}
        accessibilityLabel="Envoyer le message vocal"
        style={[styles.sendButton, disabled && styles.disabledButton]}
      >
        {disabled ? (
          <ActivityIndicator color="#081426" size="small" />
        ) : (
          <Ionicons name="send" size={18} color="#081426" />
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#10223A',
    borderTopWidth: 1,
    borderTopColor: '#263A54',
  },
  text: {
    flex: 1,
  },
  title: {
    color: '#A8B6C8',
    fontSize: 13,
  },
  iconButton: {
    padding: 6,
  },
  sendButton: {
    backgroundColor: colors.accent,
    borderRadius: 999,
    padding: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabledButton: {
    opacity: 0.6,
  },
});
