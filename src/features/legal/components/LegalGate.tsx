import { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '@/theme/tokens';
import { signOut } from '@/services/auth.service';
import {
  PRIVACY_TEXT,
  RenderLegalDocument,
  TERMS_TEXT,
} from '@/features/legal/legalContent';
import { useLegalAcceptance } from '@/features/legal/hooks/useLegalAcceptance';

export function LegalGate() {
  const { status, message, accept, retry } = useLegalAcceptance();
  const [checked, setChecked] = useState(false);
  const [sending, setSending] = useState(false);
  const [showDoc, setShowDoc] = useState<null | 'terms' | 'privacy'>(null);

  const visible = status === 'required' || status === 'error';

  async function handleAccept() {
    if (sending || !checked) return;

    setSending(true);

    try {
      await accept();
    } finally {
      setSending(false);
    }
  }

  async function handleDecline() {
    try {
      await signOut();
    } catch {
      // La session sera invalidée côté serveur ; l'utilisateur reste bloqué
      // et peut réessayer. On ne cache pas la modale.
    }
  }

  if (showDoc) {
    return (
      <Modal visible animationType="slide" presentationStyle="fullScreen">
        <SafeAreaView style={styles.docContainer}>
          <View style={styles.docHeader}>
            <Pressable
              style={styles.docBackButton}
              onPress={() => setShowDoc(null)}
              hitSlop={10}
            >
              <Text style={styles.docBackText}>← Back</Text>
            </Pressable>
          </View>

          <ScrollView
            style={styles.docScroll}
            contentContainerStyle={styles.docContent}
          >
            <RenderLegalDocument
              text={showDoc === 'terms' ? TERMS_TEXT : PRIVACY_TEXT}
            />
          </ScrollView>
        </SafeAreaView>
      </Modal>
    );
  }

  return (
    <Modal visible={visible} transparent animationType="none">
      <View style={styles.overlay}>
        <SafeAreaView style={styles.safe}>
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
          >
            {status === 'required' ? (
              <>
                <Text style={styles.title}>Terms and Privacy</Text>

                <Text style={styles.body}>
                  Please read and accept the latest Terms of Use and Privacy
                  Policy to continue using Yacu.
                </Text>

                <Pressable
                  style={styles.linkRow}
                  onPress={() => setShowDoc('terms')}
                  hitSlop={8}
                >
                  <Text style={styles.link}>Read Terms of Use</Text>
                </Pressable>

                <Pressable
                  style={styles.linkRow}
                  onPress={() => setShowDoc('privacy')}
                  hitSlop={8}
                >
                  <Text style={styles.link}>Read Privacy Policy</Text>
                </Pressable>

                <Pressable
                  style={styles.checkboxRow}
                  onPress={() => setChecked((value) => !value)}
                  hitSlop={10}
                  accessibilityLabel="I have read and accept the Terms of Use and the Privacy Policy."
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked }}
                >
                  <View style={[styles.box, checked && styles.boxChecked]}>
                    {checked && <Text style={styles.check}>✓</Text>}
                  </View>
                  <Text style={styles.checkboxLabel}>
                    I have read and accept the Terms of Use and the Privacy
                    Policy.
                  </Text>
                </Pressable>

                <Pressable
                  style={[
                    styles.primaryButton,
                    (!checked || sending) && styles.disabledButton,
                  ]}
                  onPress={handleAccept}
                  disabled={!checked || sending}
                  accessibilityLabel="Accept and continue"
                  accessibilityRole="button"
                >
                  {sending ? (
                    <ActivityIndicator color={colors.onAccent} />
                  ) : (
                    <Text style={styles.primaryButtonText}>
                      Accept and continue
                    </Text>
                  )}
                </Pressable>

                <Pressable
                  style={styles.textButton}
                  onPress={handleDecline}
                >
                  <Text style={styles.textButtonText}>Decline and sign out</Text>
                </Pressable>
              </>
            ) : (
              <>
                <Text style={styles.title}>Could not verify your agreement.</Text>

                {!!message && <Text style={styles.error}>{message}</Text>}

                <Pressable
                  style={styles.primaryButton}
                  onPress={retry}
                >
                  <Text style={styles.primaryButtonText}>Retry</Text>
                </Pressable>

                <Pressable
                  style={styles.textButton}
                  onPress={handleDecline}
                >
                  <Text style={styles.textButtonText}>Sign out</Text>
                </Pressable>
              </>
            )}
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(8,20,38,0.92)',
    justifyContent: 'center',
  },
  safe: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 28,
    paddingVertical: 40,
  },
  title: {
    color: colors.text,
    fontSize: 24,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 16,
  },
  body: {
    color: colors.textBody,
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    marginBottom: 24,
  },
  linkRow: {
    alignItems: 'center',
    paddingVertical: 10,
  },
  link: {
    color: colors.accent,
    fontSize: 16,
    fontWeight: '700',
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: 18,
    marginBottom: 24,
    gap: 12,
  },
  box: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: colors.textMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  boxChecked: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  check: {
    color: colors.onAccent,
    fontWeight: '800',
    fontSize: 16,
  },
  checkboxLabel: {
    color: colors.text,
    fontSize: 15,
    lineHeight: 22,
    flex: 1,
  },
  primaryButton: {
    backgroundColor: colors.accent,
    borderRadius: 14,
    paddingVertical: 16,
    alignItems: 'center',
    marginBottom: 14,
  },
  disabledButton: {
    opacity: 0.5,
  },
  primaryButtonText: {
    color: colors.onAccent,
    fontSize: 16,
    fontWeight: '800',
  },
  textButton: {
    alignItems: 'center',
    paddingVertical: 12,
  },
  textButtonText: {
    color: colors.textSecondary,
    fontSize: 15,
    fontWeight: '600',
  },
  error: {
    color: colors.accent,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginBottom: 24,
  },
  docContainer: {
    flex: 1,
    backgroundColor: colors.background,
  },
  docHeader: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  docBackButton: {
    alignSelf: 'flex-start',
  },
  docBackText: {
    color: colors.accent,
    fontSize: 16,
    fontWeight: '700',
  },
  docScroll: {
    flex: 1,
  },
  docContent: {
    padding: 20,
    paddingBottom: 60,
  },
});
