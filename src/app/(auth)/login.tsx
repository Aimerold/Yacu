import { supabase } from '@/lib/supabase';
import { resendSignupCode } from '@/services/auth.service';
import { Ionicons } from '@expo/vector-icons';
import { Redirect, useRouter } from 'expo-router';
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
import { SafeAreaView } from 'react-native-safe-area-context';

const C = {
  background: '#081426',
  surface: '#10223A',
  input: '#172B45',
  orange: '#FF8A32',
  white: '#FFFFFF',
  muted: '#A8B6C8',
};

function friendlyAuthError(error: unknown): string {
  if (!(error instanceof Error)) {
    return 'An error occurred.';
  }

  const code = (error as { code?: string }).code?.toLowerCase() ?? '';
  const text = error.message.toLowerCase();

  if (code === 'invalid_credentials' || text.includes('invalid login credentials')) {
    return 'Incorrect email or password.';
  }

  if (
    code === 'user_already_registered' ||
    code === 'email_address_invalid' ||
    text.includes('already registered') ||
    text.includes('already been registered')
  ) {
    return 'This email address may already have a Yacu account. Use “Sign in” or “Forgot password?”.';
  }

  if (code === 'database_error_saving_new_user' || text.includes('database error saving new user')) {
    return "Unable to create your account. The username may already be taken.";
  }

  if (
    code === 'over_email_send_rate_limit' ||
    code === 'rate_limit' ||
    text.includes('rate limit') ||
    text.includes('security purposes')
  ) {
    return 'Too many attempts. Try again in a few minutes.';
  }

  if (text.includes('network') || text.includes('fetch')) {
    return 'Unable to sign in. Check your connection.';
  }

  return error.message;
}

export default function HomeScreen() {
  const router = useRouter();

  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [sessionActive, setSessionActive] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let mounted = true;

    supabase.auth.getSession().then(async ({ data, error }) => {
      if (!mounted) return;

      if (error) {
        setMessage(error.message);
      }

      setSessionActive(!!data.session);
      setCheckingSession(false);

    });

    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        if (mounted) {
          setSessionActive(!!session);
        }
      }
    );

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  async function handleAuth() {
    if (loading) return;

    setMessage('');

    const cleanEmail = email.trim().toLowerCase();
    const cleanUsername = username.trim().toLowerCase();

    if (!cleanEmail || !password) {
      setMessage('Enter your email address and password.');
      return;
    }

    if (password.length < 8) {
      setMessage(
        'Your password must contain at least 8 characters.'
      );
      return;
    }

    if (mode === 'signup') {
      if (password !== confirmPassword) {
        setMessage('Passwords do not match.');
        return;
      }

      if (!cleanUsername) {
        setMessage('Enter a username.');
        return;
      }

      if (cleanUsername.length < 3) {
        setMessage(
          'The username must contain at least 3 characters.'
        );
        return;
      }

      if (cleanUsername.length > 20) {
        setMessage(
          'The username cannot exceed 20 characters.'
        );
        return;
      }

      if (/\s/.test(cleanUsername)) {
        setMessage(
          'The username cannot contain spaces. Use _ to separate words.'
        );
        return;
      }

      if (cleanUsername.includes('@')) {
        setMessage(
          'Enter your username without the @ symbol.'
        );
        return;
      }

      if (!/^[a-z0-9_]+$/.test(cleanUsername)) {
        setMessage(
          'The username accepts only letters a to z, numbers, and _. Accents, periods, and hyphens are not allowed.'
        );
        return;
      }

      if (!displayName.trim()) {
        setMessage('Enter your full name.');
        return;
      }
    }

    setLoading(true);

    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });

        if (error) throw error;

      } else {
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: {
              username: cleanUsername,
              display_name: displayName.trim(),
              full_name: displayName.trim(),
            },
          },
        });

        if (error) {
          const signUpCode = (error as { code?: string }).code?.toLowerCase() ?? '';
          const signUpMessage = error.message.toLowerCase();

          if (
            signUpCode === 'user_already_registered' ||
            signUpCode === 'email_address_invalid' ||
            signUpMessage.includes('user already registered') ||
            signUpMessage.includes('already registered') ||
            signUpMessage.includes('already been registered')
          ) {
            setMessage(
              'This email address may already have a Yacu account. Use “Sign in” or “Forgot password?”.'
            );

            return;
          }

          throw error;
        }

        if (!data.session) {
          router.push({
            pathname: '/verify-email',
            params: { email: cleanEmail },
          });
        } else {
          setMessage('Your Yacu account was created successfully.');
        }
      }
    } catch (error: unknown) {
      const notConfirmed =
        mode === 'login' &&
        error instanceof Error &&
        ((error as { code?: string }).code?.toLowerCase() === 'email_not_confirmed' ||
          error.message.toLowerCase().includes('email not confirmed'));

      if (notConfirmed) {
        await resendSignupCode(cleanEmail).catch(() => undefined);

        router.push({
          pathname: '/verify-email',
          params: { email: cleanEmail },
        });
      } else {
        setMessage(friendlyAuthError(error));
      }
    } finally {
      setLoading(false);
    }
  }

  if (checkingSession) {
    return (
      <View style={styles.loadingScreen}>
        <ActivityIndicator size="large" color={C.orange} />
        <Text style={styles.muted}>Loading Yacu...</Text>
      </View>
    );
  }

  if (sessionActive) {
    return <Redirect href="/(app)/(tabs)/chats" />;
  }

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        style={styles.keyboard}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={0}
      >
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={true}
        >
          <View style={styles.brand}>
            <View style={styles.logoCircle}>
              <Text style={styles.logoLetter}>Y</Text>
            </View>

            <Text style={styles.logo}>YACU</Text>

            <Text style={styles.muted}>
              Stay close to the people who matter.
            </Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.heading}>
              {mode === 'login'
                ? 'Welcome back'
                : 'Join Yacu'}
            </Text>

            <Text style={styles.muted}>
              {mode === 'login'
                ? 'Sign in to reconnect with friends.'
                : 'Create your account and start chatting.'}
            </Text>

            {mode === 'signup' && (
              <>
                <Text style={styles.label}>Full name</Text>

                <TextInput
                  style={styles.input}
                  placeholder="Full name"
                  placeholderTextColor={C.muted}
                  value={displayName}
                  onChangeText={setDisplayName}
                  autoCapitalize="words"
                />

                <Text style={styles.label}>Username</Text>

                <TextInput
                  style={styles.input}
                  placeholder="Example: Aimeroldbouanga as one word"
                  placeholderTextColor={C.muted}
                  value={username}
                  onChangeText={setUsername}
                  autoCapitalize="none"
                  autoCorrect={false}
                />

                <Text style={styles.usernameHint}>
                  3 to 20 characters: letters without accents,
                  numbers and _. No spaces or @.
                </Text>
              </>
            )}

            <Text style={styles.label}>Email address</Text>

            <TextInput
              style={styles.input}
              placeholder="example@email.com"
              placeholderTextColor={C.muted}
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
            />

            <Text style={styles.label}>Password</Text>

            <View style={styles.passwordContainer}>
              <TextInput
                style={styles.passwordInput}
                placeholder="Minimum 8 characters"
                placeholderTextColor={C.muted}
                value={password}
                onChangeText={setPassword}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
              />

              <Pressable
                onPress={() => setShowPassword(!showPassword)}
                hitSlop={10}
                accessibilityLabel={
                  showPassword
                    ? 'Hide password'
                    : 'Show password'
                }
              >
                <Ionicons
                  name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                  size={22}
                  color={C.muted}
                />
              </Pressable>
            </View>

            {mode === 'signup' && (
              <>
                <Text style={styles.label}>
                  Confirm password
                </Text>

                <View style={styles.passwordContainer}>
                  <TextInput
                    style={styles.passwordInput}
                    placeholder="Confirm your password"
                    placeholderTextColor={C.muted}
                    value={confirmPassword}
                    onChangeText={setConfirmPassword}
                    secureTextEntry={!showPassword}
                    autoCapitalize="none"
                  />

                  <Pressable
                    onPress={() => setShowPassword(!showPassword)}
                    hitSlop={10}
                    accessibilityLabel={
                      showPassword
                        ? 'Hide password'
                        : 'Show password'
                    }
                  >
                    <Ionicons
                      name={
                        showPassword
                          ? 'eye-off-outline'
                          : 'eye-outline'
                      }
                      size={22}
                      color={C.muted}
                    />
                  </Pressable>
                </View>
              </>
            )}

            {mode === 'login' && (
              <Pressable
                style={styles.forgot}
                onPress={() => router.push('/forgot-password')}
                hitSlop={8}
              >
                <Text style={styles.switchLink}>
                  Forgot password?
                </Text>
              </Pressable>
            )}

            {!!message && (
              <Text style={styles.message}>{message}</Text>
            )}

            <Pressable
              style={[
                styles.button,
                loading && styles.disabled,
              ]}
              onPress={handleAuth}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator color={C.white} />
              ) : (
                <Text style={styles.buttonText}>
                  {mode === 'login'
                    ? 'Sign in'
                    : 'Create account'}
                </Text>
              )}
            </Pressable>

            <View style={styles.switchRow}>
              <Text style={styles.muted}>
                {mode === 'login' ? (
                  <>Don&apos;t have an account yet?</>
                ) : (
                  <>Already have an account?</>
                )}
              </Text>

              <Pressable
                onPress={() => {
                  setMode(
                    mode === 'login' ? 'signup' : 'login'
                  );
                  setMessage('');
                  setConfirmPassword('');
                }}
              >
                <Text style={styles.switchLink}>
                  {mode === 'login'
                    ? ' Sign up'
                    : ' Sign in'}
                </Text>
              </Pressable>
            </View>
          </View>

          <Text style={styles.footer}>
            Yacu · Connected, everywhere.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.background,
  },
  keyboard: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingTop: 24,
    paddingBottom: 180,
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
  },
  brand: {
    alignItems: 'center',
    marginBottom: 32,
  },
  logoCircle: {
    width: 64,
    height: 64,
    borderRadius: 22,
    backgroundColor: C.orange,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  logoLetter: {
    color: C.white,
    fontSize: 38,
    fontWeight: '900',
  },
  logo: {
    color: C.white,
    fontSize: 30,
    fontWeight: '900',
    letterSpacing: 5,
  },
  card: {
    backgroundColor: C.surface,
    padding: 24,
    borderRadius: 22,
  },
  heading: {
    color: C.white,
    fontSize: 25,
    fontWeight: '800',
    marginBottom: 8,
  },
  muted: {
    color: C.muted,
    fontSize: 14,
    lineHeight: 21,
    marginTop: 8,
  },
  label: {
    color: C.white,
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 8,
    marginTop: 16,
  },
  input: {
    backgroundColor: C.input,
    borderRadius: 12,
    paddingHorizontal: 15,
    paddingVertical: 14,
    color: C.white,
    fontSize: 15,
    borderWidth: 1,
    borderColor: '#263C57',
  },
  passwordContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.input,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#263C57',
    paddingHorizontal: 15,
  },
  passwordInput: {
    flex: 1,
    paddingVertical: 14,
    color: C.white,
    fontSize: 15,
  },
  usernameHint: {
    color: C.muted,
    fontSize: 12,
    lineHeight: 18,
    marginTop: 8,
  },
  forgot: {
    alignSelf: 'flex-end',
    marginTop: 12,
  },
  message: {
    color: C.orange,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 16,
  },
  button: {
    backgroundColor: C.orange,
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 22,
  },
  buttonText: {
    color: C.white,
    fontSize: 15,
    fontWeight: '800',
  },
  disabled: {
    opacity: 0.6,
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    flexWrap: 'wrap',
    alignItems: 'center',
    marginTop: 22,
  },
  switchLink: {
    color: C.orange,
    fontSize: 13,
    fontWeight: '800',
  },
  footer: {
    textAlign: 'center',
    color: C.muted,
    marginTop: 26,
    fontSize: 12,
  },
  loadingScreen: {
    flex: 1,
    backgroundColor: C.background,
    justifyContent: 'center',
    alignItems: 'center',
  },
});