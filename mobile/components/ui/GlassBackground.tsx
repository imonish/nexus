import { BlurTargetView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import {
  createContext,
  useContext,
  useRef,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from 'react';
import { Image, StyleSheet, View, useWindowDimensions } from 'react-native';
import Svg, { Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';

import { activeTheme, appearance, colors, glows, withAlpha } from '@/constants/theme';

type BlurTarget = RefObject<ComponentRef<typeof View> | null>;

const BlurTargetContext = createContext<BlurTarget | null>(null);

/**
 * Glass surfaces read this to know what to blur.
 * On Android, `expo-blur` can only blur views wrapped in a `BlurTargetView`,
 * so the glows live inside one and every glass surface points at it.
 */
export function useBlurTarget(): BlurTarget | null {
  return useContext(BlurTargetContext);
}

type GlassBackgroundProps = {
  children: ReactNode;
};

/** The theme's backdrop behind every screen: the lion in the dark, or soft glows with a crystal bolt. */
export function GlassBackground({ children }: GlassBackgroundProps) {
  const targetRef = useRef<ComponentRef<typeof View>>(null);
  const { width, height } = useWindowDimensions();
  const boltSize = Math.min(width * 1.5, height * 0.95);

  return (
    <BlurTargetContext.Provider value={targetRef}>
      <View style={styles.root}>
        <BlurTargetView ref={targetRef} style={styles.glows}>
          {activeTheme.backdrop === 'lion' ? <LionInTheDark /> : null}
          <Svg width={width} height={height}>
            <Defs>
              {glows.map((glow) => (
                <RadialGradient key={glow.id} id={`glow-${glow.id}`} cx="50%" cy="50%" r="50%">
                  <Stop offset="0" stopColor={glow.color} stopOpacity={glow.opacity} />
                  <Stop offset="0.5" stopColor={glow.color} stopOpacity={glow.opacity * 0.45} />
                  <Stop offset="1" stopColor={glow.color} stopOpacity={0} />
                </RadialGradient>
              ))}
            </Defs>
            {glows.map((glow) => (
              <Ellipse
                key={glow.id}
                cx={glow.cx * width}
                cy={glow.cy * height}
                rx={glow.rx * width}
                ry={glow.ry * height}
                fill={`url(#glow-${glow.id})`}
              />
            ))}
          </Svg>
          {/* The Nexus crystal bolt, large and faint, so glass cards frost it like a wallpaper. */}
          {activeTheme.backdrop === 'bolt' ? (
            <Image
              source={require('../../assets/logo.png')}
              resizeMode="contain"
              style={[
                styles.bolt,
                {
                  width: boltSize,
                  height: boltSize,
                  left: width * 0.5 - boltSize * 0.42,
                  top: height * 0.46 - boltSize * 0.5,
                },
              ]}
            />
          ) : null}
        </BlurTargetView>
        {children}
      </View>
    </BlurTargetContext.Provider>
  );
}

/** One still picture, dimmed until text on it is easy to read. It never moves, so it costs nothing. */
function LionInTheDark() {
  return (
    <>
      <Image
        source={require('../../assets/lion/still.jpg')}
        resizeMode="cover"
        style={[StyleSheet.absoluteFill, styles.lion]}
      />
      <LinearGradient
        colors={[withAlpha(colors.background, 0.35), withAlpha(colors.background, 1)]}
        locations={[0, 0.7]}
        style={StyleSheet.absoluteFill}
      />
    </>
  );
}

const styles = StyleSheet.create({
  lion: {
    width: '100%',
    height: '100%',
    opacity: 0.3,
  },
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  bolt: {
    position: 'absolute',
    // Strong enough to glow on the dark theme, a soft hint on the light ones.
    opacity: appearance.blurTint === 'dark' ? 0.7 : 0.3,
    transform: [{ rotate: '8deg' }],
  },
  glows: {
    ...StyleSheet.absoluteFill,
    // Opaque, so an Android blur of this layer never lets content leak through.
    backgroundColor: colors.background,
    pointerEvents: 'none',
  },
});
