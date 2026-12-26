import {
  AccountError,
  PASSWORD_MIN_LENGTH,
  requestPasswordReset,
  resetPasswordWithCode,
} from '@/services/auth.service';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

const RESEND_DELAY_SECONDS = 60;

export default function ResetPasswordScreen() {
  const router = useRouter();
  const { email } = useLocalSearchParams<{ email?: string }>();

  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(RESEND_DELAY_SECONDS);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  useEffect(() => {
    const timer =
      cooldown > 0
        ? setTimeout(() => setCooldown((value) => value - 1), 1000)
        : null;

    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [cooldown]);

  async function handleSubmit() {
    if (loading || !email) return;

    const cleanCode = code.trim();

    if (!/^\d{6,10}$/.test(cleanCode)) {
      setError('Enter the code received by email (numbers only).');
      return;
    }

    if (password.length < PASSWORD_MIN_LENGTH) {
      setError(
        `The password must contain at least ${PASSWORD_MIN_LENGTH} characters.`
      );
      return;
    }

    if (password !== confirm) {
      setError('The two passwords do not match.');
      return;
    }

    setLoading(true);
    setError('');
    setInfo('');

    try {
      await resetPasswordWithCode({
        email,
        code: cleanCode,
        newPassword: password,
      });

      router.replace('/');
    } catch (e) {
      setError(
        e instanceof AccountError
          ? e.message
          : 'Unable to reset the password.'
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleResend() {
    if (!email || resending || cooldown > 0) return;

    setResending(true);
    setError('');
    setInfo('');

    try {
      await requestPasswordReset(email);
      setCooldown(RESEND_DELAY_SECONDS);
      setInfo('A new code was sent.');
    } catch (e) {
      setError(
        e instanceof AccountError ? e.message : 'Unable to send the code.'
      );
    } finally {
      setResending(false);
    }
  }

  if (!email) {
    return (
      <View style={styles.flex}>
        <View style={styles.content}>
          <Text style={styles.title}>Invalid link</Text>
          <Text style={styles.subtitle}>
            Start again from the sign-in screen.
          </Text>
          <Pressable style={styles.button} onPress={() => router.back()}>
            <Text style={styles.buttonText}>Back</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <Text style={styles.back}>← Back</Text>
        </Pressable>

        <Text style={styles.title}>New password</Text>
        <Text style={styles.subtitle}>
          If an account exists for {email}, a code was sent to it.
          Enter it below, then choose your new password.
        </Text>

        <Text style={styles.label}>Code received by email</Text>
        <TextInput
          style={styles.input}
          value={code}
          onChangeText={setCode}
          placeholder="123456"
          placeholderTextColor="#8493A8"
          keyboardType="number-pad"
          maxLength={10}
          editable={!loading}
        />

        <Text style={styles.label}>New password</Text>
        <TextInput
          style={styles.input}
          value={password}
          onChangeText={setPassword}
          placeholder={`${PASSWORD_MIN_LENGTH} characters minimum`}
          placeholderTextColor="#8493A8"
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          editable={!loading}
        />

        <Text style={styles.label}>Confirm password</Text>
        <TextInput
          style={styles.input}
          value={confirm}
          onChangeText={setConfirm}
          placeholder="Repeat password"
          placeholderTextColor="#8493A8"
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          editable={!loading}
          onSubmitEditing={handleSubmit}
        />

        {!!error && <Text style={styles.error}>{error}</Text>}
        {!!info && <Text style={styles.info}>{info}</Text>}

        <Pressable
          style={[styles.button, loading && styles.buttonDisabled]}
          onPress={handleSubmit}
          disabled={loading}
        >
          {loading ? (
            <ActivityIndicator color="#081426" />
          ) : (
            <Text style={styles.buttonText}>Change password</Text>
          )}
        </Pressable>

        <Pressable
          style={styles.resend}
          onPress={handleResend}
          disabled={cooldown > 0 || resending}
        >
          <Text
            style={[
              styles.resendText,
              (cooldown > 0 || resending) && styles.resendDisabled,
            ]}
          >
            {cooldown > 0
              ? `Resend code in ${cooldown} s`
              : 'Resend code'}
          </Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    backgroundColor: '#081426',
  },
  container: {
    flex: 1,
  },
  content: {
    padding: 24,
    paddingTop: 60,
    paddingBottom: 40,
  },
  back: {
    color: '#FF8A32',
    fontSize: 16,
    marginBottom: 30,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 26,
    fontWeight: '700',
  },
  subtitle: {
    color: '#A8B6C8',
    lineHeight: 21,
    marginTop: 10,
    marginBottom: 20,
  },
  label: {
    color: '#A8B6C8',
    fontSize: 13,
    marginBottom: 8,
    marginTop: 12,
  },
  input: {
    backgroundColor: '#10223A',
    color: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#263A54',
    borderRadius: 12,
    paddingHorizontal: 14,
    minHeight: 48,
  },
  error: {
    color: '#FF8A32',
    marginTop: 14,
    lineHeight: 20,
  },
  info: {
    color: '#A8B6C8',
    marginTop: 14,
  },
  button: {
    backgroundColor: '#FF8A32',
    borderRadius: 14,
    alignItems: 'center',
    paddingVertical: 15,
    marginTop: 24,
  },
  buttonDisabled: {
    opacity: 0.7,
  },
  buttonText: {
    color: '#081426',
    fontSize: 16,
    fontWeight: '700',
  },
  resend: {
    alignItems: 'center',
    marginTop: 18,
    padding: 8,
  },
  resendText: {
    color: '#FF8A32',
    fontWeight: '600',
  },
  resendDisabled: {
    color: '#8493A8',
  },
});
