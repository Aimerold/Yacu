import type { Profile } from '@/services/profile.service';
import {
  getMyProfile,
  ProfileError,
  updateMyProfile,
} from '@/services/profile.service';
import { Stack, useRouter } from 'expo-router';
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

const DISPLAY_NAME_MAX = 50;
const BIO_MAX = 160;

export default function ProfileEditScreen() {
  const router = useRouter();

  const [profile, setProfile] = useState<Profile | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const result = await getMyProfile();

        if (!active) return;

        setProfile(result);
        setDisplayName(result.display_name ?? '');
        setUsername(result.username);
        setBio(result.bio ?? '');
      } catch {
        if (active) {
          setError('Unable to load your profile.');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    load();

    return () => {
      active = false;
    };
  }, []);

  async function handleSave() {
    if (!profile || saving) return;

    setError('');

    const changes: {
      display_name?: string;
      username?: string;
      bio?: string;
    } = {};

    const nextName = displayName.trim();
    const nextUsername = username.trim().toLowerCase();
    const nextBio = bio.trim();

    if (nextName !== (profile.display_name ?? '')) {
      if (!nextName) {
        setError('The display name cannot be empty.');
        return;
      }

      if (nextName.length > DISPLAY_NAME_MAX) {
        setError(
          `The display name cannot exceed ${DISPLAY_NAME_MAX} characters.`
        );
        return;
      }

      changes.display_name = nextName;
    }

    if (nextUsername !== profile.username) {
      if (!nextUsername) {
        setError('Enter a username.');
        return;
      }

      if (nextUsername.length < 3) {
        setError(
          'The username must contain at least 3 characters.'
        );
        return;
      }

      if (nextUsername.length > 20) {
        setError(
          'The username cannot exceed 20 characters.'
        );
        return;
      }

      if (/\s/.test(nextUsername)) {
        setError(
          'The username cannot contain spaces. Use _ to separate words.'
        );
        return;
      }

      if (nextUsername.includes('@')) {
        setError(
          'Enter your username without the @ symbol.'
        );
        return;
      }

      if (!/^[a-z0-9_]+$/.test(nextUsername)) {
        setError(
          'The username accepts only letters a to z, numbers, and _. Accents, periods, and hyphens are not allowed.'
        );
        return;
      }

      changes.username = nextUsername;
    }

    if (nextBio !== (profile.bio ?? '')) {
      if (nextBio.length > BIO_MAX) {
        setError(
          `The bio cannot exceed ${BIO_MAX} characters.`
        );
        return;
      }

      changes.bio = nextBio;
    }

    if (Object.keys(changes).length === 0) {
      router.back();
      return;
    }

    setSaving(true);

    try {
      await updateMyProfile(changes);
      router.back();
    } catch (e) {
      const code =
        e instanceof ProfileError
          ? e.code
          : e instanceof Error
            ? e.message.toLowerCase()
            : '';

      if (
        code === 'username_taken' ||
        code.includes('duplicate') ||
        code.includes('unique') ||
        code.includes('23505')
      ) {
        setError('This username is already taken.');
      } else {
        setError(
          'Unable to save changes. Try again.'
        );
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <Stack.Screen options={{ headerShown: false }} />

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Pressable
          onPress={() => router.back()}
          hitSlop={12}
        >
          <Text style={styles.back}>← Cancel</Text>
        </Pressable>

        <Text style={styles.title}>Edit profile</Text>

        {loading ? (
          <ActivityIndicator
            color="#FF8A32"
            size="large"
            style={styles.loader}
          />
        ) : !profile ? (
          <Text style={styles.error}>{error}</Text>
        ) : (
          <View>
            <Text style={styles.label}>Display name</Text>

            <TextInput
              style={styles.input}
              value={displayName}
              onChangeText={setDisplayName}
              maxLength={DISPLAY_NAME_MAX}
              placeholder="Your name"
              placeholderTextColor="#8493A8"
            />

            <Text style={styles.label}>Username</Text>

            <TextInput
              style={styles.input}
              value={username}
              onChangeText={setUsername}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="nom_utilisateur"
              placeholderTextColor="#8493A8"
            />

            <Text style={styles.usernameHint}>
              3 to 20 characters: letters without accents,
              numbers and _. No spaces or @.
            </Text>

            <Text style={styles.label}>Bio</Text>

            <TextInput
              style={[styles.input, styles.bioInput]}
              value={bio}
              onChangeText={setBio}
              maxLength={BIO_MAX}
              multiline
              placeholder="Tell us about yourself"
              placeholderTextColor="#8493A8"
            />

            <Text style={styles.counter}>
              {bio.length}/{BIO_MAX}
            </Text>

            {!!error && (
              <Text style={styles.error}>{error}</Text>
            )}

            <Pressable
              style={[
                styles.saveButton,
                saving && styles.saveDisabled,
              ]}
              onPress={handleSave}
              disabled={saving}
            >
              {saving ? (
                <ActivityIndicator color="#081426" />
              ) : (
                <Text style={styles.saveText}>Save</Text>
              )}
            </Pressable>
          </View>
        )}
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
    marginBottom: 24,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 26,
    fontWeight: '700',
    marginBottom: 24,
  },
  loader: {
    marginTop: 30,
  },
  label: {
    color: '#A8B6C8',
    fontSize: 13,
    marginBottom: 8,
    marginTop: 8,
  },
  input: {
    backgroundColor: '#10223A',
    color: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#263A54',
    borderRadius: 12,
    paddingHorizontal: 14,
    minHeight: 48,
    marginBottom: 8,
  },
  usernameHint: {
    color: '#8493A8',
    fontSize: 12,
    lineHeight: 18,
    marginBottom: 12,
  },
  bioInput: {
    minHeight: 100,
    paddingTop: 14,
    textAlignVertical: 'top',
  },
  counter: {
    color: '#8493A8',
    fontSize: 12,
    textAlign: 'right',
  },
  error: {
    color: '#FF8A32',
    marginTop: 14,
  },
  saveButton: {
    backgroundColor: '#FF8A32',
    borderRadius: 14,
    alignItems: 'center',
    paddingVertical: 15,
    marginTop: 24,
  },
  saveDisabled: {
    opacity: 0.7,
  },
  saveText: {
    color: '#081426',
    fontSize: 16,
    fontWeight: '700',
  },
});
