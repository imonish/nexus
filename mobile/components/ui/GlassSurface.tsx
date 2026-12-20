import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View, type ViewProps } from 'react-native';

import { appearance, blurIntensity, colors, supportsBlur } from '@/constants/theme';

import { useBlurTarget } from './GlassBackground';

export type GlassSurfaceProps = ViewProps & {
  radius: number;
  intensity?: number;
  /** Turn the real blur off, e.g. inside a Modal (a separate window on Android). */
  blur?: boolean;
  /** More opaque fill, for sheets and toasts that sit on top of other content. */
  strong?: boolean;
  /** Overrides the fill colour (used for tinted badges and pressed states). */
  fillColor?: string;
  /** Stronger top highlight, for round buttons. */
  highlight?: boolean;
};

/**
 * The building block of every glass element: blur + translucent fill +
 * 1 px light border + a lighter top edge. Cards, pills, buttons, the tab bar,
 * sheets and toasts are all built on top of it.
 */
export function GlassSurface({
  radius,
  intensity = blurIntensity,
  blur = true,
  strong = false,
  fillColor,
  highlight = false,
  style,
  children,
  ...rest
}: GlassSurfaceProps) {
  const blurTarget = useBlurTarget();
  const useBlur = blur && supportsBlur;
  const fallbackFill = strong ? colors.glass.fallbackStrong : colors.glass.fallback;
  const fill =
    fillColor ?? (useBlur ? (strong ? colors.glass.fillStrong : colors.glass.fill) : fallbackFill);

  return (
    <View style={[styles.base, { borderRadius: radius }, style]} {...rest}>
      {useBlur ? (
        <BlurView
          intensity={strong ? intensity + 20 : intensity}
          tint={appearance.blurTint}
          blurTarget={blurTarget ?? undefined}
          blurMethod="dimezisBlurViewSdk31Plus"
          style={[StyleSheet.absoluteFill, styles.layer, { borderRadius: radius }]}
        />
      ) : null}
      <View style={[StyleSheet.absoluteFill, styles.layer, { backgroundColor: fill }]} />
      <LinearGradient
        colors={[highlight ? colors.glass.sheenStrong : colors.glass.sheen, 'transparent']}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: highlight ? 0.75 : 0.55 }}
        style={[StyleSheet.absoluteFill, styles.layer]}
      />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.glass.border,
    boxShadow: `0 6px 18px ${colors.shadow}`,
    // Own stacking context, so the background layers below can sit under every child.
    zIndex: 0,
  },
  layer: {
    // On the web, absolutely positioned layers would otherwise paint over
    // children that are not positioned, such as SVG icons.
    zIndex: -1,
    pointerEvents: 'none',
  },
});
