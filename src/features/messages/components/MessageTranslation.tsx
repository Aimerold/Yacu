import { Ionicons } from '@expo/vector-icons';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import type { TranslationState } from '@/features/messages/utils/translation.utils';
import { LANGUAGE_LABELS, type TranslationLanguage } from '@/services/translation.service';

type Props = {
  state: TranslationState;
  mine: boolean;
  targetLanguage: TranslationLanguage;
  onTranslate: () => void;
  onToggleVisibility: () => void;
  onRetry: () => void;
};

export default function MessageTranslation({
  state,
  mine,
  targetLanguage,
  onTranslate,
  onToggleVisibility,
  onRetry,
}: Props) {
  const hasTranslation = !!state.translatedText;

  if (state.loading) {
    return (
      <View style={styles.container}>
        <ActivityIndicator size="small" color={mine ? '#5A3511' : '#FF8A32'} />
        <Text style={[styles.label, mine ? styles.labelMine : styles.labelTheirs]}>
          Translating…
        </Text>
      </View>
    );
  }

  if (state.error) {
    return (
      <Pressable style={styles.container} onPress={onRetry}>
        <Ionicons
          name="refresh-outline"
          size={14}
          color={mine ? '#5A3511' : '#FF8A32'}
        />
        <Text style={[styles.errorText, mine ? styles.errorMine : styles.errorTheirs]}>
          Translation failed · Try again
        </Text>
      </Pressable>
    );
  }

  if (!hasTranslation) {
    return null;
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={[styles.label, mine ? styles.labelMine : styles.labelTheirs]}>
          {LANGUAGE_LABELS[targetLanguage]?.toUpperCase() ?? targetLanguage.toUpperCase()}
        </Text>

        <Pressable onPress={onToggleVisibility} hitSlop={8}>
          <Text style={[styles.toggle, mine ? styles.toggleMine : styles.toggleTheirs]}>
            {state.visible ? 'Hide' : 'Show'}
          </Text>
        </Pressable>
      </View>

      {state.visible && (
        <Text style={[styles.text, mine ? styles.textMine : styles.textTheirs]}>
          {state.translatedText}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginTop: 8,
    flexDirection: 'column',
    gap: 4,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  label: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  labelMine: {
    color: '#5A3511',
  },
  labelTheirs: {
    color: '#FF8A32',
  },
  toggle: {
    fontSize: 12,
    fontWeight: '600',
  },
  toggleMine: {
    color: '#5A3511',
  },
  toggleTheirs: {
    color: '#A8B6C8',
  },
  text: {
    fontSize: 15,
    lineHeight: 20,
  },
  textMine: {
    color: '#3E230A',
  },
  textTheirs: {
    color: '#E8EBF0',
  },
  errorText: {
    fontSize: 13,
    fontWeight: '600',
  },
  errorMine: {
    color: '#5A3511',
  },
  errorTheirs: {
    color: '#FF8A32',
  },
});
