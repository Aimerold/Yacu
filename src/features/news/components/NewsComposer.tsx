import { Ionicons } from '@expo/vector-icons';
import { useMemo } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { colors } from '@/theme/tokens';
import type { PreparedImage } from '@/services/media.service';

const MAX_LENGTH = 5000;

type Props = {
  content: string;
  image: PreparedImage | null;
  submitting: boolean;
  error: string;
  onChangeText: (value: string) => void;
  onPickImage: (source: 'library' | 'camera') => void;
  onRemoveImage: () => void;
  onSubmit: () => void;
};

export default function NewsComposer({
  content,
  image,
  submitting,
  error,
  onChangeText,
  onPickImage,
  onRemoveImage,
  onSubmit,
}: Props) {
  const trimmed = content.trim();
  const canSubmit = (trimmed.length > 0 || image !== null) && !submitting;
  const remaining = MAX_LENGTH - content.length;
  const approachingLimit = remaining <= 200 && remaining >= 0;

  const previewSize = useMemo(() => {
    if (!image) return null;
    const maxHeight = 120;
    const maxWidth = 160;
    const aspect = image.width / image.height;
    if (aspect > maxWidth / maxHeight) {
      return { width: maxWidth, height: maxWidth / aspect };
    }
    return { width: maxHeight * aspect, height: maxHeight };
  }, [image]);

  return (
    <View style={styles.container} testID="news-composer">
      <View style={styles.inputRow}>
        <TextInput
          style={styles.input}
          placeholder="Quoi de neuf ?"
          placeholderTextColor={colors.textMuted}
          value={content}
          onChangeText={onChangeText}
          multiline
          maxLength={MAX_LENGTH}
          textAlignVertical="center"
          accessibilityLabel="Contenu de la publication"
        />
      </View>

      <View style={styles.footer}>
        <View style={styles.mediaButtons}>
          <Pressable
            style={styles.iconButton}
            onPress={() => onPickImage('library')}
            disabled={submitting}
            accessibilityLabel="Choisir une photo"
          >
            <Ionicons name="image-outline" size={22} color={colors.textSecondary} />
          </Pressable>

          {Platform.OS !== 'web' && (
            <Pressable
              style={styles.iconButton}
              onPress={() => onPickImage('camera')}
              disabled={submitting}
              accessibilityLabel="Prendre une photo"
            >
              <Ionicons name="camera-outline" size={22} color={colors.textSecondary} />
            </Pressable>
          )}
        </View>

        <View style={styles.right}>
          {approachingLimit && (
            <Text style={[styles.counter, remaining <= 50 && styles.counterWarning]}>
              {remaining}
            </Text>
          )}

          <Pressable
            style={[styles.submitButton, !canSubmit && styles.submitButtonDisabled]}
            onPress={onSubmit}
            disabled={!canSubmit}
            accessibilityLabel="Publier"
          >
            {submitting ? (
              <ActivityIndicator color={colors.onAccent} size="small" />
            ) : (
              <Text style={styles.submitText}>Publier</Text>
            )}
          </Pressable>
        </View>
      </View>

      {image && (
        <View style={styles.previewRow}>
          <Image
            source={{ uri: image.uri }}
            style={[styles.previewImage, previewSize ?? styles.previewFallback]}
            resizeMode="contain"
            accessibilityLabel="Aperçu de la photo"
          />
          <Pressable
            style={styles.removeButton}
            onPress={onRemoveImage}
            disabled={submitting}
            accessibilityLabel="Retirer la photo"
          >
            <Ionicons name="close-circle" size={22} color={colors.textMuted} />
          </Pressable>
        </View>
      )}

      {!!error && <Text style={styles.error}>{error}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 12,
    marginBottom: 12,
  },
  inputRow: {
    minHeight: 40,
  },
  input: {
    color: colors.text,
    fontSize: 15,
    lineHeight: 20,
    minHeight: 40,
    maxHeight: 120,
    paddingTop: 8,
    paddingBottom: 8,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  mediaButtons: {
    flexDirection: 'row',
    gap: 4,
  },
  iconButton: {
    padding: 8,
  },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  counter: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: '600',
  },
  counterWarning: {
    color: colors.accent,
  },
  submitButton: {
    backgroundColor: colors.accent,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 8,
    minWidth: 80,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitButtonDisabled: {
    opacity: 0.4,
  },
  submitText: {
    color: colors.onAccent,
    fontSize: 14,
    fontWeight: '700',
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    gap: 8,
  },
  previewImage: {
    borderRadius: 10,
    backgroundColor: colors.border,
  },
  previewFallback: {
    width: 64,
    height: 64,
  },
  removeButton: {
    padding: 4,
  },
  error: {
    color: colors.accent,
    fontSize: 13,
    marginTop: 10,
  },
});
