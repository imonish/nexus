import type { LucideIcon } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, GlassSurface } from '@/components/ui';
import { SCREEN_PADDING } from '@/constants/layout';
import { colors, spacing } from '@/constants/theme';

type OnboardingScreenProps = {
  /** Glass badge icon. Leave it out to show the Nexus app icon instead. */
  icon?: LucideIcon;
  title: string;
  subtitle: string;
  children: ReactNode;
};

const BADGE = 72;
const APP_ICON = 88;

/** Full-screen layout for the pairing steps: glass icon, big title, then the form. */
export function OnboardingScreen({ icon: Icon, title, subtitle, children }: OnboardingScreenProps) {
  const insets = useSafeAreaInsets();

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: insets.top + spacing.xxxl,
            paddingBottom: insets.bottom + spacing.xxl,
          },
        ]}>
        <View style={styles.inner}>
          <View style={styles.hero}>
            {Icon ? (
              <GlassSurface radius={BADGE / 2} highlight style={styles.badge}>
                <Icon size={30} color={colors.text} strokeWidth={1.8} />
              </GlassSurface>
            ) : (
              <Image
                source={require('../../assets/icon.png')}
                style={styles.appIcon}
                accessibilityIgnoresInvertColors
                accessible
                accessibilityLabel="Nexus"
              />
            )}
            <AppText variant="largeTitle" align="center" accessibilityRole="header">
              {title}
            </AppText>
            <AppText variant="callout" tone="secondary" align="center">
              {subtitle}
            </AppText>
          </View>
          {children}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: SCREEN_PADDING,
  },
  inner: {
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    gap: spacing.xxl,
  },
  hero: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
  },
  appIcon: {
    width: APP_ICON,
    height: APP_ICON,
    // iOS app-icon corner shape is about 22 % of the size.
    borderRadius: APP_ICON * 0.225,
    marginBottom: spacing.md,
    boxShadow: `0 10px 30px ${colors.shadow}`,
  },
  badge: {
    width: BADGE,
    height: BADGE,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
});
