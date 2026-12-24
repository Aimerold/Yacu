import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Avatar from '@/components/ui/Avatar';
import { useMyProfile } from '@/hooks/useMyProfile';
import { NEWS_ENABLED } from '@/features/news/config';
import { colors } from '@/theme/tokens';

type AppHeaderProps = {
  showNewsButton?: boolean;
};

/** En-tête commun aux onglets : nom de l'app à gauche, photo de profil à droite. */
export default function AppHeader({ showNewsButton = false }: AppHeaderProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const profile = useMyProfile();

  const name = profile?.display_name || profile?.username || '';
  const canShowNews = showNewsButton && NEWS_ENABLED;

  return (
    <View style={[styles.container, { paddingTop: insets.top + 12 }]}>
      <Text style={styles.logo}>
        Yacu<Text style={styles.dot}>.</Text>
      </Text>

      {canShowNews && (
        <Pressable
          style={styles.newsButton}
          onPress={() => router.push('/news' as never)}
          accessibilityLabel="Ouvrir le fil d'actualité"
          hitSlop={8}
        >
          <Ionicons name="newspaper-outline" size={22} color={colors.onAccent} />
          <Text style={styles.newsText}>News</Text>
        </Pressable>
      )}

      <Pressable
        onPress={() => router.navigate('/(app)/(tabs)/settings')}
        accessibilityLabel="Ouvrir les paramètres"
        hitSlop={8}
      >
        <Avatar name={name} uri={profile?.avatar_url} size={40} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 22,
    paddingBottom: 10,
    backgroundColor: colors.background,
  },
  logo: {
    color: colors.text,
    fontSize: 30,
    fontWeight: '800',
  },
  dot: {
    color: colors.accent,
  },
  newsButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.accent,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginRight: 10,
  },
  newsText: {
    color: colors.onAccent,
    fontSize: 14,
    fontWeight: '700',
  },
});