import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  LANGUAGE_LABELS,
  TRANSLATION_LANGUAGES,
  type TranslationLanguage,
} from '@/services/translation.service';

type Props = {
  visible: boolean;
  currentLanguage: TranslationLanguage | null;
  saving: boolean;
  onSelect: (language: TranslationLanguage | null) => void;
  onClose: () => void;
};

export default function TranslationSettingsModal({
  visible,
  currentLanguage,
  saving,
  onSelect,
  onClose,
}: Props) {
  const [selected, setSelected] = useState<TranslationLanguage | null>(
    currentLanguage
  );

  function handleClose() {
    setSelected(currentLanguage);
    onClose();
  }

  function handleConfirm(language: TranslationLanguage | null) {
    onSelect(language);
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={handleClose}
    >
      <Pressable style={styles.overlay} onPress={handleClose}>
        <Pressable style={styles.sheet} onPress={() => undefined}>
          <Text style={styles.title}>Translation language</Text>
          <Text style={styles.subtitle}>
            Choose the language to translate messages into.
          </Text>

          <Pressable
            style={[styles.option, selected === null && styles.optionSelected]}
            onPress={() => setSelected(null)}
            disabled={saving}
          >
            <Text style={[styles.optionText, selected === null && styles.optionTextSelected]}>
              Disabled
            </Text>
            {selected === null && (
              <Ionicons name="checkmark" size={18} color="#FF8A32" />
            )}
          </Pressable>

          {TRANSLATION_LANGUAGES.map((language) => (
            <Pressable
              key={language}
              style={[
                styles.option,
                selected === language && styles.optionSelected,
              ]}
              onPress={() => setSelected(language)}
              disabled={saving}
            >
              <Text
                style={[
                  styles.optionText,
                  selected === language && styles.optionTextSelected,
                ]}
              >
                {LANGUAGE_LABELS[language]}
              </Text>
              {selected === language && (
                <Ionicons name="checkmark" size={18} color="#FF8A32" />
              )}
            </Pressable>
          ))}

          <View style={styles.actions}>
            <Pressable
              style={[styles.button, styles.cancelButton]}
              onPress={handleClose}
              disabled={saving}
            >
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </Pressable>

            <Pressable
              style={[styles.button, styles.confirmButton, saving && styles.disabled]}
              onPress={() => handleConfirm(selected)}
              disabled={saving}
            >
              <Text style={styles.confirmButtonText}>
                {saving ? 'Saving…' : 'Save'}
              </Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#10223A',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 20,
    paddingBottom: 32,
    borderWidth: 1,
    borderColor: '#263A54',
  },
  title: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 6,
  },
  subtitle: {
    color: '#A8B6C8',
    fontSize: 14,
    marginBottom: 18,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#081426',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#263A54',
  },
  optionSelected: {
    borderColor: '#FF8A32',
  },
  optionText: {
    color: '#FFFFFF',
    fontSize: 16,
  },
  optionTextSelected: {
    color: '#FF8A32',
    fontWeight: '700',
  },
  actions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 18,
  },
  button: {
    flex: 1,
    alignItems: 'center',
    borderRadius: 12,
    paddingVertical: 13,
  },
  cancelButton: {
    backgroundColor: '#263A54',
  },
  cancelButtonText: {
    color: '#FFFFFF',
    fontWeight: '600',
  },
  confirmButton: {
    backgroundColor: '#FF8A32',
  },
  confirmButtonText: {
    color: '#081426',
    fontWeight: '700',
  },
  disabled: {
    opacity: 0.6,
  },
});
