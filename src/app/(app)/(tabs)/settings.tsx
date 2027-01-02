import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import AppHeader from '@/components/layout/AppHeader';
import Avatar from '@/components/ui/Avatar';
import { invalidateMyProfile, useMyProfile } from '@/hooks/useMyProfile';
import { useUserSettings } from '@/hooks/useUserSettings';
import {
  AccountError,
  deleteMyAccount,
  getCurrentEmail,
  signOut,
} from '@/services/auth.service';
import { pickAvatar, removeAvatar, setAvatar } from '@/services/avatar.service';
import { MediaError } from '@/services/media.service';
import { getMemberSince } from '@/services/profile-meta.service';
import { formatMemberSince } from '@/utils/format';
import { colors } from '@/theme/tokens';



type RowProps = {
  label: string;
  hint?: string;
  onPress: () => void;
};



function SettingsRow({ label, hint, onPress }: RowProps) {
  return (
    <Pressable style={styles.row} onPress={onPress}>
      <View style={styles.rowText}>
        <Text style={styles.rowLabel}>{label}</Text>
        {!!hint && <Text style={styles.rowHint}>{hint}</Text>}
      </View>
      <Text style={styles.chevron}>›</Text>
    </Pressable>
  );
}



type ToggleRowProps = {
  label: string;
  hint?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
};



function ToggleRow({ label, hint, value, onValueChange }: ToggleRowProps) {
  return (
    <View style={styles.row}>
      <View style={styles.rowText}>
        <Text style={styles.rowLabel}>{label}</Text>
        {!!hint && <Text style={styles.rowHint}>{hint}</Text>}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: colors.border, true: colors.accent }}
        thumbColor={colors.text}
        ios_backgroundColor={colors.border}
      />
    </View>
  );
}



export default function SettingsScreen() {
  const router = useRouter();
  const profile = useMyProfile();
  const {
    settings,
    loading: settingsLoading,
    error: settingsError,
    update: updateSettings,
    reload: reloadSettings,
  } = useUserSettings();



  const [email, setEmail] = useState<string | null>(null);
  const [memberSince, setMemberSince] = useState<string | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarInfo, setAvatarInfo] = useState('');
  const [avatarError, setAvatarError] = useState('');
  const [loggingOut, setLoggingOut] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const [deleteError, setDeleteError] = useState('');



  const profileId = profile?.id;



  useEffect(() => {
    let active = true;



    getCurrentEmail().then((value) => {
      if (active) setEmail(value);
    });



    return () => {
      active = false;
    };
  }, []);



  useEffect(() => {
    let active = true;



    if (profileId) {
      getMemberSince(profileId)
        .then((value) => {
          if (active) setMemberSince(value);
        })
        .catch(() => undefined);
    }



    return () => {
      active = false;
    };
  }, [profileId]);



  async function handleChangeAvatar(source: 'library' | 'camera') {
    if (avatarBusy) return;



    setAvatarError('');
    setAvatarInfo('');



    try {
      const prepared = await pickAvatar(source);



      if (!prepared) return;



      setAvatarBusy(true);
      await setAvatar(prepared);
      invalidateMyProfile();
      setAvatarInfo('Profile photo updated.');
    } catch (e) {
      setAvatarError(
        e instanceof MediaError
          ? e.message
          : 'Unable to update the photo. Try again.'
      );
    } finally {
      setAvatarBusy(false);
    }
  }



  async function handleRemoveAvatar() {
    if (avatarBusy) return;



    setAvatarError('');
    setAvatarInfo('');
    setAvatarBusy(true);



    try {
      await removeAvatar();
      invalidateMyProfile();
      setAvatarInfo('Profile photo removed.');
    } catch (e) {
      setAvatarError(
        e instanceof MediaError
          ? e.message
          : 'Unable to remove the photo. Try again.'
      );
    } finally {
      setAvatarBusy(false);
    }
  }



  async function handleLogout() {
    if (loggingOut) return;



    setLoggingOut(true);
    setError('');



    try {
      await signOut();
      router.replace('/');
    } catch {
      setError('Unable to sign out. Try again.');
      setLoggingOut(false);
    }
  }



  async function handleDelete() {
    if (deleting) return;



    if (!password) {
      setDeleteError('Enter your password to confirm.');
      return;
    }



    setDeleting(true);
    setDeleteError('');



    try {
      await deleteMyAccount(password);
      router.replace('/');
    } catch (e) {
      setDeleteError(
        e instanceof AccountError
          ? e.message
          : 'Unable to delete right now. Please try again later.'
      );
      setDeleting(false);
    }
  }



  function closeDeletePanel() {
    if (deleting) return;



    setDeleteOpen(false);
    setPassword('');
    setShowPassword(false);
    setDeleteError('');
  }



  const name = profile?.display_name || profile?.username || '';



  return (
    <View style={styles.container}>
      <AppHeader />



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
          automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
        >
          <Text style={styles.title}>Settings</Text>



          <View style={styles.profileCard}>
            <View style={styles.avatarWrap}>
              <Avatar name={name} uri={profile?.avatar_url} size={72} />
              {avatarBusy && (
                <View style={styles.avatarOverlay}>
                  <ActivityIndicator color={colors.accent} />
                </View>
              )}
            </View>



            {profile ? (
              <>
                <Text style={styles.profileName}>{name}</Text>
                <Text style={styles.profileUsername}>@{profile.username}</Text>
                {!!profile.bio && (
                  <Text style={styles.profileBio}>{profile.bio}</Text>
                )}
                {!!memberSince && (
                  <Text style={styles.memberSince}>
                    {formatMemberSince(memberSince)}
                  </Text>
                )}
              </>
            ) : (
              <ActivityIndicator color={colors.accent} style={styles.profileLoader} />
            )}



            <Pressable
              style={styles.editButton}
              onPress={() => router.push('/(app)/profile-edit')}
            >
              <Text style={styles.editButtonText}>Edit profile</Text>
            </Pressable>
          </View>



          <Text style={styles.section}>Profile photo</Text>
          <View style={styles.group}>
            <SettingsRow
              label="Choose from library"
              onPress={() => handleChangeAvatar('library')}
            />



            {Platform.OS !== 'web' && (
              <SettingsRow
                label="Take a photo"
                onPress={() => handleChangeAvatar('camera')}
              />
            )}



            {!!profile?.avatar_url && (
              <Pressable
                style={styles.row}
                onPress={handleRemoveAvatar}
                disabled={avatarBusy}
              >
                <Text style={styles.dangerLabel}>Remove photo</Text>
              </Pressable>
            )}
          </View>



          {!!avatarInfo && <Text style={styles.info}>{avatarInfo}</Text>}
          {!!avatarError && <Text style={styles.error}>{avatarError}</Text>}



          <Text style={styles.section}>Account</Text>
          <View style={styles.group}>
            <View style={styles.row}>
              <View style={styles.rowText}>
                <Text style={styles.rowLabel}>Email address</Text>
                <Text style={styles.rowHint}>{email ?? '—'}</Text>
              </View>
            </View>



            <SettingsRow
              label="Change password"
              onPress={() => router.push('/(app)/change-password')}
            />
          </View>



          <Text style={styles.section}>Privacy</Text>
          <View style={styles.group}>
            {settings ? (
              <>
                <ToggleRow
                  label="Last seen"
                  hint="If you hide it, you will not see it for others either."
                  value={settings.show_last_seen}
                  onValueChange={(value) => updateSettings({ show_last_seen: value })}
                />
                <ToggleRow
                  label="Online presence"
                  hint="Show when you are online."
                  value={settings.show_online_status}
                  onValueChange={(value) =>
                    updateSettings({ show_online_status: value })
                  }
                />
                <ToggleRow
                  label="Typing indicator"
                  hint="Show “typing…” while you write."
                  value={settings.typing_indicator_enabled}
                  onValueChange={(value) =>
                    updateSettings({ typing_indicator_enabled: value })
                  }
                />
                <ToggleRow
                  label="Read receipts"
                  hint="If disabled, others cannot see when you have read their messages."
                  value={settings.read_receipts_enabled}
                  onValueChange={(value) =>
                    updateSettings({ read_receipts_enabled: value })
                  }
                />
              </>
            ) : settingsLoading ? (
              <View style={styles.row}>
                <ActivityIndicator color={colors.accent} />
              </View>
            ) : (
              <Pressable style={styles.row} onPress={reloadSettings}>
                <Text style={styles.rowLabel}>Retry loading settings</Text>
              </Pressable>
            )}



            <SettingsRow
              label="Blocked users"
              hint="Manage people you have blocked"
              onPress={() => router.push('/(app)/blocked-users')}
            />
          </View>



          {!!settingsError && <Text style={styles.error}>{settingsError}</Text>}



          <Text style={styles.section}>Legal</Text>
          <View style={styles.group}>
            <SettingsRow
              label="Terms of Use"
              onPress={() => router.push('/(app)/legal/terms' as never)}
            />
            <SettingsRow
              label="Privacy Policy"
              onPress={() => router.push('/(app)/legal/privacy' as never)}
            />
          </View>



          <Text style={styles.section}>Notifications</Text>
          <View style={styles.group}>
            {settings ? (
              <ToggleRow
                label="Push notifications"
                hint="Your choice is saved and applied when notifications arrive."
                value={settings.push_notifications_enabled}
                onValueChange={(value) =>
                  updateSettings({ push_notifications_enabled: value })
                }
              />
            ) : (
              <View style={styles.row}>
                <Text style={styles.rowHint}>
                  {settingsLoading ? 'Loading…' : 'Unavailable'}
                </Text>
              </View>
            )}
          </View>



          <Text style={styles.section}>Session</Text>
          <View style={styles.group}>
            <Pressable
              style={styles.row}
              onPress={handleLogout}
              disabled={loggingOut}
            >
              {loggingOut ? (
                <ActivityIndicator color={colors.accent} />
              ) : (
                <Text style={styles.rowLabel}>Sign out</Text>
              )}
            </Pressable>
          </View>



          {!!error && <Text style={styles.error}>{error}</Text>}



          <Text style={styles.section}>Danger zone</Text>
          <View style={styles.group}>
            {deleteOpen ? (
              <View style={styles.deletePanel}>
                <Text style={styles.deleteTitle}>Delete my account</Text>
                <Text style={styles.deleteText}>
                  This action is permanent. Your profile, chats, messages, and photos
                  will be deleted, including for people you chat with.
                </Text>



                <Text style={styles.deleteLabel}>
                  Enter your password to confirm
                </Text>



                <View style={styles.passwordContainer}>
                  <TextInput
                    style={styles.passwordInput}
                    value={password}
                    onChangeText={setPassword}
                    secureTextEntry={!showPassword}
                    autoCapitalize="none"
                    autoCorrect={false}
                    editable={!deleting}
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
                      color={colors.textMuted}
                    />
                  </Pressable>
                </View>



                {!!deleteError && <Text style={styles.error}>{deleteError}</Text>}



                <View style={styles.deleteActions}>
                  <Pressable
                    style={[styles.smallButton, styles.neutralButton]}
                    onPress={closeDeletePanel}
                    disabled={deleting}
                  >
                    <Text style={styles.neutralText}>Cancel</Text>
                  </Pressable>



                  <Pressable
                    style={[styles.smallButton, styles.dangerButton]}
                    onPress={handleDelete}
                    disabled={deleting}
                  >
                    {deleting ? (
                      <ActivityIndicator color={colors.onAccent} />
                    ) : (
                      <Text style={styles.dangerText}>Delete</Text>
                    )}
                  </Pressable>
                </View>
              </View>
            ) : (
              <Pressable style={styles.row} onPress={() => setDeleteOpen(true)}>
                <Text style={styles.dangerLabel}>Delete my account</Text>
              </Pressable>
            )}
          </View>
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
  keyboard: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 22,
    paddingBottom: 160,
  },
  title: {
    color: colors.text,
    fontSize: 26,
    fontWeight: '700',
    marginTop: 14,
    marginBottom: 18,
  },
  profileCard: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 18,
    padding: 22,
  },
  avatarWrap: {
    width: 72,
    height: 72,
  },
  avatarOverlay: {
    ...StyleSheet.absoluteFill,
    borderRadius: 36,
    backgroundColor: 'rgba(8,20,38,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileLoader: {
    marginTop: 18,
  },
  profileName: {
    color: colors.text,
    fontSize: 21,
    fontWeight: '700',
    marginTop: 14,
  },
  profileUsername: {
    color: colors.accent,
    marginTop: 5,
  },
  profileBio: {
    color: colors.textBody,
    textAlign: 'center',
    marginTop: 12,
    lineHeight: 20,
  },
  memberSince: {
    color: colors.textMuted,
    fontSize: 13,
    marginTop: 12,
  },
  editButton: {
    backgroundColor: colors.accent,
    borderRadius: 12,
    marginTop: 18,
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  editButtonText: {
    color: colors.onAccent,
    fontWeight: '700',
  },
  section: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginTop: 26,
    marginBottom: 10,
  },
  group: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 15,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    gap: 12,
  },
  rowText: {
    flex: 1,
  },
  rowLabel: {
    color: colors.text,
    fontSize: 15,
  },
  rowHint: {
    color: colors.textSecondary,
    fontSize: 13,
    marginTop: 3,
    lineHeight: 18,
  },
  chevron: {
    color: colors.textMuted,
    fontSize: 22,
    marginLeft: 8,
  },
  info: {
    color: colors.textSecondary,
    marginTop: 12,
    lineHeight: 20,
  },
  error: {
    color: colors.accent,
    marginTop: 12,
    lineHeight: 20,
  },
  dangerLabel: {
    color: colors.accent,
    fontSize: 15,
    fontWeight: '600',
  },
  deletePanel: {
    padding: 16,
  },
  deleteTitle: {
    color: colors.accent,
    fontSize: 16,
    fontWeight: '700',
  },
  deleteText: {
    color: colors.textBody,
    lineHeight: 20,
    marginTop: 8,
  },
  deleteLabel: {
    color: colors.textSecondary,
    fontSize: 13,
    marginTop: 16,
    marginBottom: 8,
  },
  passwordContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.input,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    minHeight: 48,
  },
  passwordInput: {
    flex: 1,
    color: colors.text,
    paddingVertical: 12,
  },
  deleteActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 16,
  },
  smallButton: {
    flex: 1,
    alignItems: 'center',
    borderRadius: 10,
    paddingVertical: 12,
  },
  neutralButton: {
    backgroundColor: colors.border,
  },
  neutralText: {
    color: colors.text,
    fontWeight: '600',
  },
  dangerButton: {
    backgroundColor: colors.accent,
  },
  dangerText: {
    color: colors.onAccent,
    fontWeight: '700',
  },
});