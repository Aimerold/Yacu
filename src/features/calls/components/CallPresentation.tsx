import Avatar from '@/components/ui/Avatar';
import { colors } from '@/theme/tokens';
import {
  Animated,
  Dimensions,
  Easing,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useEffect, useMemo } from 'react';

type Props = {
  name: string;
  avatar: string | null;
  subtitle: string;
  /** Anime l'opacité du sous-titre pour indiquer que l'appel sonne. */
  animatedSubtitle?: boolean;
  duration?: string | null;
  actions: React.ReactNode;
  error?: string;
  testID?: string;
};

const { height: screenHeight, width: screenWidth } = Dimensions.get('window');

export default function CallPresentation({
  name,
  avatar,
  subtitle,
  animatedSubtitle = false,
  duration,
  actions,
  error,
  testID,
}: Props) {
  const insets = useSafeAreaInsets();

  const pulseAnim = useMemo(() => new Animated.Value(1), []);
  useEffect(() => {
    if (!animatedSubtitle) return;

    // Le driver natif n'est pas supporté par React Native Web ; on utilise le
    // driver JS sur web pour éviter l'avertissement sans impacter Android/iOS.
    const useNativeDriver = Platform.OS !== 'web';

    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 0.55,
          duration: 900,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 900,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver,
        }),
      ])
    );
    animation.start();
    return () => {
      animation.stop();
    };
  }, [animatedSubtitle, pulseAnim]);

  const avatarSize = Math.min(screenHeight * 0.26, screenWidth * 0.45, 180);
  const subtitleNode = animatedSubtitle ? (
    <Animated.Text style={[styles.subtitle, { opacity: pulseAnim }]}>
      {subtitle}
    </Animated.Text>
  ) : (
    <Text style={styles.subtitle}>{subtitle}</Text>
  );

  return (
    <View style={styles.root} testID={testID}>
      <View style={styles.backgroundLayer} />

      <View
        style={[
          styles.content,
          {
            paddingTop: insets.top + 40,
            paddingBottom: Math.max(insets.bottom, 24),
          },
        ]}
      >
        <View style={styles.callerBlock}>
          <View
            style={[styles.avatarWrapper, { width: avatarSize, height: avatarSize }]}
          >
            <View
              style={[
                styles.avatarRing,
                {
                  width: avatarSize + 16,
                  height: avatarSize + 16,
                  borderRadius: (avatarSize + 16) / 2,
                },
              ]}
            />
            <Avatar name={name} uri={avatar} size={avatarSize} />
          </View>

          <Text style={styles.name} numberOfLines={2}>
            {name}
          </Text>
          {subtitleNode}
          {duration ? <Text style={styles.duration}>{duration}</Text> : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}
        </View>

        <View style={styles.actions}>{actions}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
    overflow: 'hidden',
  },
  backgroundLayer: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.background,
  },
  content: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: 32,
    zIndex: 1,
  },
  callerBlock: {
    alignItems: 'center',
    marginTop: screenHeight * 0.06,
  },
  avatarWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.35,
    shadowRadius: 28,
    elevation: 20,
  },
  avatarRing: {
    position: 'absolute',
    borderWidth: 2,
    borderColor: 'rgba(255, 138, 50, 0.35)',
  },
  name: {
    color: colors.text,
    fontSize: 32,
    fontWeight: '700',
    textAlign: 'center',
    marginTop: 28,
    letterSpacing: -0.5,
  },
  subtitle: {
    color: colors.textSecondary,
    fontSize: 17,
    textAlign: 'center',
    marginTop: 10,
  },
  duration: {
    color: colors.accent,
    fontSize: 20,
    fontWeight: '600',
    textAlign: 'center',
    marginTop: 8,
    fontVariant: ['tabular-nums'],
  },
  error: {
    color: '#EF4444',
    fontSize: 15,
    textAlign: 'center',
    marginTop: 12,
    lineHeight: 22,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-evenly',
    width: '100%',
    marginTop: 'auto',
    paddingTop: 24,
    marginBottom: 28,
  },
});
