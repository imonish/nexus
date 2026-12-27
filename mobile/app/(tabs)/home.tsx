import { LinearGradient } from 'expo-linear-gradient';
import { router, useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useState, type ReactNode } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Daylight } from '@/components/home/Daylight';
import { EyeToEye } from '@/components/home/EyeToEye';
import { HomeHeader } from '@/components/home/HomeHeader';
import { HomeNote } from '@/components/home/HomeNote';
import { InkProvider } from '@/components/home/InkContext';
import { PointsOfLight } from '@/components/home/PointsOfLight';
import { QuickScenes } from '@/components/home/QuickScenes';
import { TalkOverlay } from '@/components/home/TalkOverlay';
import { LionBackdrop } from '@/components/lion/LionBackdrop';
import { LeaveSheet } from '@/components/pairing/LeaveSheet';
import { dayInk, nightInk } from '@/constants/ink';
import { TAB_BAR_HEIGHT, tabBarBottomOffset } from '@/constants/layout';
import { toUserMessage } from '@/lib/api/errors';
import { useTalk } from '@/lib/assistant/talk';
import { greetingFor } from '@/lib/format';
import { useDevices, useScenes } from '@/lib/hooks/queries';
import { useAppInForeground } from '@/lib/hooks/useAppInForeground';
import { useNow } from '@/lib/hooks/useNow';
import { useOwnDeviceId } from '@/lib/hooks/useOwnDeviceId';
import { useSteadyLive } from '@/lib/hooks/useSteadyLive';
import { useLion } from '@/lib/lion/store';
import { awakeSummary, sortDevices } from '@/lib/lion/summary';
import { selectApiMode, useSession } from '@/lib/store/session';

const HEADER = 44;

/**
 * Home: the lion, with the owner's devices and quick scenes on top of it. The
 * lion is never only decoration: its light shows the hub connection and the
 * last scene, and it turns into your voice while you hold the mic.
 */
export default function HomeScreen() {
  const now = useNow();
  const devices = useDevices();
  const scenes = useScenes();
  const live = useSteadyLive();
  const ownId = useOwnDeviceId();
  const isDemo = useSession(selectApiMode) === 'mock';
  const demoMode = useSession((state) => state.demoMode);
  const setPreferDemo = useSession((state) => state.setPreferDemo);
  const [leaveOpen, setLeaveOpen] = useState(false);
  // A paired phone only looks at the samples: one tap brings its own hub back.
  const leaveDemo = () => (demoMode ? setLeaveOpen(true) : setPreferDemo(false));
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const visible = useAppInForeground();
  const focused = useIsFocused();

  const view = useLion((state) => state.view);
  const motion = useLion((state) => state.motion);
  const scene = useLion((state) => state.scene);
  const setScene = useLion((state) => state.setScene);
  const phase = useTalk((state) => state.phase);
  const day = useLion((state) => state.day) && phase === 'idle';
  const ink = day ? dayInk : nightInk;

  const [lionLive, setLionLive] = useState(false);
  const [middle, setMiddle] = useState(300);
  const [panelTop, setPanelTop] = useState(480);
  const [titleBottom, setTitleBottom] = useState(170);
  const [pickedId, setPickedId] = useState<string | null>(null);
  /** The hour the sun was dragged to. Null follows the clock. */
  const [sunHour, setSunHour] = useState<number | null>(null);

  const top = Math.max(14, insets.top);
  const under = top + HEADER;
  const list = devices.data ? sortDevices(devices.data) : [];
  const picked = view === 'c' ? list.find((device) => device.id === pickedId) : undefined;
  const hour = sunHour ?? now.getHours() + now.getMinutes() / 60;
  const bottomSpace = tabBarBottomOffset(insets.bottom) + TAB_BAR_HEIGHT + 12;

  const onHour = useCallback(
    (next: number) => {
      setSunHour(next);
      setScene(null); // the sun is the light again
    },
    [setScene],
  );
  const onPanelLayout = (event: LayoutChangeEvent) => setPanelTop(event.nativeEvent.layout.y);
  const onTitleLayout = ({ nativeEvent: { layout } }: LayoutChangeEvent) =>
    setTitleBottom(layout.y + layout.height);

  const refresh = () => {
    void devices.refetch();
    void scenes.refetch();
  };

  // How much of the panel may cover the lion's chin, per view (from the design).
  const low = panelTop + { a: 44, b: 26, c: picked ? 10 : 84 }[view];
  const state = {
    view,
    live,
    talking: phase === 'listening',
    scene,
    hour,
    shape: picked?.battery ? `${Math.round(picked.battery.percent)}%` : null,
    running: visible && focused,
    still: reduceMotion,
    top: under + 2,
    hi: view === 'b' ? titleBottom : under + 76,
    low,
  };

  const sunDate = new Date(now);
  sunDate.setHours(Math.floor(hour), 0, 0, 0);
  const shared = {
    greeting: greetingFor(view === 'b' ? sunDate : now),
    summary: awakeSummary(devices.data, live),
    devices: list,
    now,
    ownId,
    openDevice: (id: string) => router.push({ pathname: '/device/[id]', params: { id } }),
    bottomSpace,
    onPanelLayout,
  };

  let content: ReactNode = (
    <QuickScenes devices={devices.data} scenes={scenes.data} loading={scenes.isPending} />
  );
  if (devices.error && !devices.data) {
    content = (
      <HomeNote
        title="Couldn't load your devices"
        message={toUserMessage(devices.error)}
        onRetry={refresh}
      />
    );
  } else if (devices.data?.length === 0) {
    content = (
      <HomeNote
        title="No devices yet"
        message="Start the Nexus agent on a laptop and it will show up here."
      />
    );
  }

  const calm = phase === 'idle';
  const fade = useAnimatedStyle(() => ({ opacity: withTiming(calm ? 1 : 0, { duration: 400 }) }));

  return (
    <InkProvider value={ink}>
      {focused ? <StatusBar style={day ? 'dark' : 'light'} /> : null}
      <View style={styles.root}>
        <LionBackdrop
          key={motion}
          state={state}
          onHour={onHour}
          onMiddle={setMiddle}
          onLive={setLionLive}
        />
        {view === 'b' && calm && lionLive ? null : <Shade points={view === 'c' && calm} />}

        <Animated.View
          pointerEvents={calm ? 'box-none' : 'none'}
          accessibilityElementsHidden={!calm}
          importantForAccessibility={calm ? 'auto' : 'no-hide-descendants'}
          style={[StyleSheet.absoluteFill, fade]}>
          {view === 'a' ? <EyeToEye {...shared}>{content}</EyeToEye> : null}
          {view === 'b' ? (
            <Daylight
              {...shared}
              hour={hour}
              onHour={onHour}
              onNow={() => setSunHour(null)}
              top={under + 10}
              onTitleLayout={onTitleLayout}>
              {content}
            </Daylight>
          ) : null}
          {view === 'c' ? (
            <PointsOfLight
              {...shared}
              picked={picked?.id ?? null}
              onPick={setPickedId}
              livePoints={lionLive}
              top={under + 12}
              onTitleLayout={onTitleLayout}>
              {content}
            </PointsOfLight>
          ) : null}
          <HomeHeader
            top={top}
            live={live}
            onLeaveDemo={isDemo ? leaveDemo : null}
            onRefresh={refresh}
          />
        </Animated.View>

        <TalkOverlay middle={middle} bottom={bottomSpace + 6} />
        <LeaveSheet visible={leaveOpen} onClose={() => setLeaveOpen(false)} />
      </View>
    </InkProvider>
  );
}

/** Darkens the lower half, so the text on it stays readable whatever the lion does. */
function Shade({ points }: { points: boolean }) {
  return points ? (
    <LinearGradient
      colors={['rgba(2, 4, 8, 0)', 'rgba(0, 0, 0, 0.85)']}
      locations={[0.6, 0.9]}
      style={styles.shade}
    />
  ) : (
    <LinearGradient
      colors={[
        'rgba(2, 4, 8, 0.36)',
        'rgba(2, 4, 8, 0)',
        'rgba(2, 4, 8, 0)',
        'rgba(2, 4, 8, 0.72)',
        'rgba(2, 4, 8, 0.95)',
      ]}
      locations={[0, 0.16, 0.48, 0.68, 0.88]}
      style={styles.shade}
    />
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000000',
  },
  shade: {
    ...StyleSheet.absoluteFill,
    pointerEvents: 'none',
  },
});
