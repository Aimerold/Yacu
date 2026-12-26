import AppHeader from '@/components/layout/AppHeader';
import Avatar from '@/components/ui/Avatar';
import { getGroupById } from '@/services/conversation.service';
import {
  pickGroupAvatar,
  type PreparedGroupAvatar,
  updateGroup,
  uploadGroupAvatar,
} from '@/services/group.service';
import { colors } from '@/theme/tokens';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

export default function EditGroupScreen() {
  const router = useRouter();
  const { conversationId } = useLocalSearchParams<{
    conversationId: string;
  }>();

  const [name, setName] = useState('');
  const [group, setGroup] = useState<{
    name: string;
    avatar_url: string | null;
  } | null>(null);
  const [selectedAvatar, setSelectedAvatar] =
    useState<PreparedGroupAvatar | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!conversationId) {
      throw new Error('Group ID not found.');
    }

    const groupResult = await getGroupById(conversationId);

    if (!groupResult) {
      throw new Error('Group not found or access denied.');
    }

    return {
      name: groupResult.name ?? '',
      avatar_url: groupResult.avatar_url ?? null,
    };
  }, [conversationId]);

  useEffect(() => {
    let active = true;

    load()
      .then((groupData) => {
        if (active) {
          setName(groupData.name);
          setGroup(groupData);
          setError('');
        }
      })
      .catch((e: unknown) => {
        if (!active) return;

        const message =
          e instanceof Error
            ? e.message
            : 'Unable to load the group.';

        setError(message);
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [load]);

  function handlePickAvatar() {
    Alert.alert(
      'Group photo',
      'Choose a source',
      [
        {
          text: 'Photo library',
          onPress: () => {
            void (async () => {
              try {
                const picked = await pickGroupAvatar('library');
                if (picked) setSelectedAvatar(picked);
              } catch (e) {
                const message =
                  e instanceof Error
                    ? e.message
                    : 'Unable to select a photo.';

                Alert.alert('Error', message);
              }
            })();
          },
        },
        {
          text: 'Camera',
          onPress: () => {
            void (async () => {
              try {
                const picked = await pickGroupAvatar('camera');
                if (picked) setSelectedAvatar(picked);
              } catch (e) {
                const message =
                  e instanceof Error
                    ? e.message
                    : 'Unable to take a photo.';

                Alert.alert('Error', message);
              }
            })();
          },
        },
        {
          text: 'Cancel',
          style: 'cancel',
        },
      ]
    );
  }

  async function handleSave() {
    if (!conversationId) return;

    const trimmedName = name.trim();

    if (trimmedName.length < 2) {
      setError('The group name must contain at least 2 characters.');
      return;
    }

    try {
      setSaving(true);
      setError('');

      let avatarUrl: string | null = group?.avatar_url ?? null;

      if (selectedAvatar) {
        setUploadingAvatar(true);
        avatarUrl = await uploadGroupAvatar(
          conversationId,
          selectedAvatar.base64
        );
        setUploadingAvatar(false);
      }

      await updateGroup(conversationId, trimmedName, avatarUrl);

      router.back();
    } catch (e) {
      const message =
        e instanceof Error ? e.message : 'Unable to edit the group.';

      setUploadingAvatar(false);
      setError(message);
      Alert.alert('Error', message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <View style={styles.container}>
      <AppHeader />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.title}>Edit group</Text>

          {loading ? (
            <ActivityIndicator color={colors.accent} size="large" />
          ) : (
            <>
              <View style={styles.avatarSection}>
                <Avatar
                  name={name || 'Group'}
                  uri={selectedAvatar?.uri ?? group?.avatar_url}
                  size={120}
                />

                <Pressable
                  style={[
                    styles.changePhotoButton,
                    uploadingAvatar && styles.disabledButton,
                  ]}
                  onPress={handlePickAvatar}
                  disabled={uploadingAvatar}
                  accessibilityLabel="Change group photo"
                >
                  {uploadingAvatar ? (
                    <ActivityIndicator
                      size="small"
                      color={colors.accent}
                    />
                  ) : (
                    <>
                      <Ionicons
                        name="camera"
                        size={18}
                        color={colors.accent}
                      />

                      <Text style={styles.changePhotoText}>
                        Change photo
                      </Text>
                    </>
                  )}
                </Pressable>
              </View>

              <Text style={styles.label}>Group name</Text>
              <TextInput
                style={styles.input}
                placeholder="Group name"
                placeholderTextColor={colors.textMuted}
                value={name}
                onChangeText={setName}
                maxLength={50}
              />

              {error ? <Text style={styles.error}>{error}</Text> : null}

              <Pressable
                style={[
                  styles.saveButton,
                  (saving || uploadingAvatar) && styles.disabledButton,
                ]}
                onPress={handleSave}
                disabled={saving || uploadingAvatar}
                accessibilityLabel="Save changes"
              >
                {saving ? (
                  <ActivityIndicator color={colors.onAccent} />
                ) : (
                  <Text style={styles.saveButtonText}>Save</Text>
                )}
              </Pressable>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  flex: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 20,
    paddingBottom: 140,
  },
  title: {
    color: colors.text,
    fontSize: 26,
    fontWeight: '700',
    marginTop: 14,
    marginBottom: 20,
  },
  label: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 8,
  },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    color: colors.text,
    paddingHorizontal: 14,
    minHeight: 48,
    marginBottom: 20,
  },

  avatarSection: {
    alignItems: 'center',
    marginBottom: 24,
    gap: 14,
  },

  changePhotoButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 16,
  },

  changePhotoText: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  error: {
    color: '#ef4444',
    fontSize: 14,
    marginBottom: 16,
  },
  saveButton: {
    backgroundColor: colors.accent,
    borderRadius: 14,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabledButton: {
    opacity: 0.6,
  },
  saveButtonText: {
    color: colors.onAccent,
    fontSize: 16,
    fontWeight: '700',
  },
});
