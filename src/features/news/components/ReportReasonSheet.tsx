import { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { REPORT_REASONS } from '@/features/news/reportReasons';
import { colors } from '@/theme/tokens';

type Props = {
  visible: boolean;
  title: string;
  onClose: () => void;
  onSubmit: (reason: string) => Promise<void>;
};

export default function ReportReasonSheet({
  visible,
  title,
  onClose,
  onSubmit,
}: Props) {
  const [reason, setReason] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  function handleClose() {
    if (sending) return;
    setReason(null);
    setError('');
    onClose();
  }

  async function handleSubmit() {
    if (!reason || sending) return;

    setSending(true);
    setError('');
    try {
      await onSubmit(reason);
      setReason(null);
    } catch (e) {
      const message =
        e instanceof Error
          ? e.message
          : 'Unable to send the report. Try again.';
      setError(message);
    } finally {
      setSending(false);
    }
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={handleClose}
    >
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          <Text style={styles.sheetTitle}>{title}</Text>
          <Text style={styles.sheetSubtitle}>What is the problem?</Text>

          {REPORT_REASONS.map((item) => {
            const selected = reason === item.value;
            return (
              <Pressable
                key={item.value}
                style={[styles.option, selected && styles.optionSelected]}
                onPress={() => setReason(item.value)}
                disabled={sending}
                accessibilityLabel={item.label}
                testID={`reason-${item.value}`}
              >
                <Text
                  style={[
                    styles.optionText,
                    selected && styles.optionTextSelected,
                  ]}
                >
                  {item.label}
                </Text>
              </Pressable>
            );
          })}

          {!!error && (
            <Text style={styles.errorText} testID="report-error">
              {error}
            </Text>
          )}

          <View style={styles.sheetActions}>
            <Pressable
              style={[styles.sheetButton, styles.cancelButton]}
              onPress={handleClose}
              disabled={sending}
              accessibilityLabel="Cancel"
              testID="report-cancel"
            >
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>

            <Pressable
              style={[
                styles.sheetButton,
                styles.submitButton,
                (!reason || sending) && styles.submitButtonDisabled,
              ]}
              onPress={() => void handleSubmit()}
              disabled={!reason || sending}
              accessibilityLabel="Send"
              testID="report-send"
            >
              {sending ? (
                <ActivityIndicator color={colors.onAccent} />
              ) : (
                <Text style={styles.submitText}>Send</Text>
              )}
            </Pressable>
          </View>
        </View>
      </View>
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
    maxHeight: '85%',
    backgroundColor: colors.background,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 22,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sheetTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '700',
  },
  sheetSubtitle: {
    color: colors.textSecondary,
    marginTop: 6,
    marginBottom: 16,
  },
  option: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    marginBottom: 10,
  },
  optionSelected: {
    borderColor: colors.accent,
  },
  optionText: {
    color: colors.text,
    fontSize: 15,
  },
  optionTextSelected: {
    color: colors.accent,
    fontWeight: '600',
  },
  errorText: {
    color: colors.accent,
    fontSize: 13,
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 4,
  },
  sheetActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 18,
  },
  sheetButton: {
    flex: 1,
    alignItems: 'center',
    borderRadius: 12,
    paddingVertical: 14,
  },
  cancelButton: {
    backgroundColor: colors.border,
  },
  cancelText: {
    color: colors.text,
    fontWeight: '600',
  },
  submitButton: {
    backgroundColor: colors.accent,
  },
  submitButtonDisabled: {
    opacity: 0.4,
  },
  submitText: {
    color: colors.onAccent,
    fontWeight: '700',
  },
});
