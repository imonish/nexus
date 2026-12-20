import { LinearGradient } from 'expo-linear-gradient';
import { ChevronLeft } from 'lucide-react-native';
import { useRef, type ComponentProps, type ComponentRef, type ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DemoDataNote } from '@/components/DemoDataNote';
import { AppText, RoundGlassButton } from '@/components/ui';
import { CONTENT_MAX_WIDTH, SCREEN_PADDING } from '@/constants/layout';
import { colors, spacing, withAlpha } from '@/constants/theme';
import { useTabBarSpace } from '@/lib/hooks/useTabBarSpace';

export type ScreenProps = {
  title: string;
  /** Small line above the title, e.g. the date. */
  eyebrow?: string;
  /** Line under the title. */
  subtitle?: string;
  headerRight?: ReactNode;
  children: ReactNode;
  /** Pass both to enable pull-to-refresh. */
  refreshing?: boolean;
  onRefresh?: () => void;
  /** Keep the newest content in view (chat). */
  autoScrollToEnd?: boolean;
  /** More room at the bottom, e.g. for a floating button above the tab bar. */
  extraBottomSpace?: number;
  /** Shows a round back button above the title (screens pushed over the tabs). */
  onBack?: () => void;
  /** False for screens without the floating tab bar, which need less room at the bottom. */
  withTabBar?: boolean;
  /** A feature the real hub doesn't have yet: shows a "Demo data" note under the title. */
  demoFeature?: ComponentProps<typeof DemoDataNote>['feature'];
};

/**
 * Standard tab screen: safe-area aware scroll view with a large title,
 * room at the bottom for the floating tab bar, and a soft fade under the
 * status bar so content never collides with the clock.
 */
export function Screen({
  title,
  eyebrow,
  subtitle,
  headerRight,
  children,
  refreshing = false,
  onRefresh,
  autoScrollToEnd = false,
  extraBottomSpace = 0,
  onBack,
  withTabBar = true,
  demoFeature,
}: ScreenProps) {
  const insets = useSafeAreaInsets();
  const tabBarSpace = useTabBarSpace();
  const bottomSpace = withTabBar ? tabBarSpace : insets.bottom + spacing.xxl;
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);

  return (
    <View style={styles.root}>
      <ScrollView
        ref={scrollRef}
        contentInsetAdjustmentBehavior="never"
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => {
          if (autoScrollToEnd) scrollRef.current?.scrollToEnd({ animated: true });
        }}
        contentContainerStyle={{
          paddingTop: insets.top + spacing.md,
          paddingBottom: bottomSpace + extraBottomSpace,
          paddingHorizontal: SCREEN_PADDING,
        }}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.text}
              colors={[colors.accent]}
              progressBackgroundColor={colors.white}
              progressViewOffset={insets.top}
            />
          ) : undefined
        }>
        <View style={styles.inner}>
          {onBack ? (
            <RoundGlassButton
              icon={ChevronLeft}
              size={44}
              blur={false}
              accessibilityLabel="Back"
              onPress={onBack}
              style={styles.back}
            />
          ) : null}
          <View style={styles.header}>
            <View style={styles.headerText}>
              {eyebrow ? (
                <AppText variant="footnote" tone="secondary" weight="600" style={styles.eyebrow}>
                  {eyebrow.toUpperCase()}
                </AppText>
              ) : null}
              <AppText variant="largeTitle" accessibilityRole="header">
                {title}
              </AppText>
              {subtitle ? (
                <AppText variant="subhead" tone="secondary">
                  {subtitle}
                </AppText>
              ) : null}
              {demoFeature ? <DemoDataNote feature={demoFeature} /> : null}
            </View>
            {headerRight ? <View style={styles.headerRight}>{headerRight}</View> : null}
          </View>
          {children}
        </View>
      </ScrollView>
      <LinearGradient
        colors={[withAlpha(colors.background, 0.92), withAlpha(colors.background, 0)]}
        style={[styles.topFade, { height: insets.top + spacing.lg }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  inner: {
    width: '100%',
    maxWidth: CONTENT_MAX_WIDTH,
    alignSelf: 'center',
  },
  back: {
    alignSelf: 'flex-start',
    marginBottom: spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    marginBottom: spacing.xl,
    gap: spacing.md,
  },
  headerText: {
    flex: 1,
    gap: spacing.xxs,
  },
  eyebrow: {
    letterSpacing: 0.6,
  },
  headerRight: {
    paddingBottom: spacing.xs,
  },
  topFade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    pointerEvents: 'none',
  },
});
