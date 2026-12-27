import { ChevronRight } from 'lucide-react-native';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { AppText, PressableScale } from '@/components/ui';
import { HOME_PADDING } from '@/constants/layout';
import { tapHaptic } from '@/lib/haptics';

import { BatteryNumber } from './BatteryNumber';
import { deviceFact, spokenDevice } from './deviceText';
import { useInk } from './InkContext';
import type { HomeViewProps } from './types';

type PointsOfLightProps = HomeViewProps & {
  /** The device whose number the lion is forming. */
  picked: string | null;
  onPick: (id: string | null) => void;
  /** False with the still picture: then the number is ordinary text. */
  livePoints: boolean;
  top: number;
  onTitleLayout: (event: LayoutChangeEvent) => void;
};

/** View C: the lion is made of glowing points. Tap a device and they form its battery number. */
export function PointsOfLight(props: PointsOfLightProps) {
  const { greeting, summary, devices, now, ownId, openDevice, bottomSpace } = props;
  const { picked, onPick, livePoints, top, onTitleLayout, onPanelLayout, children } = props;
  const ink = useInk();
  const device = devices.find((entry) => entry.id === picked);

  return (
    <>
      <View
        style={[styles.title, { top }, device ? styles.hidden : null]}
        onLayout={onTitleLayout}
        accessibilityElementsHidden={Boolean(device)}
        importantForAccessibility={device ? 'no-hide-descendants' : 'auto'}>
        <AppText
          weight="400"
          accessibilityRole="header"
          style={[styles.greeting, { color: ink.text }]}>
          {greeting}
        </AppText>
        <AppText variant="subhead" weight="400" style={{ color: ink.dim }}>
          {summary}
        </AppText>
      </View>

      <View style={[styles.panel, { paddingBottom: bottomSpace }]} onLayout={onPanelLayout}>
        <View style={styles.facts} accessibilityLiveRegion="polite">
          {device ? (
            <Animated.View key={device.id} entering={FadeIn.delay(350).duration(500)}>
              {livePoints ? null : (
                <View style={styles.plainNumber}>
                  <BatteryNumber battery={device.battery} size={96} />
                </View>
              )}
              <View style={styles.factRow}>
                <AppText
                  variant="body"
                  numberOfLines={1}
                  style={[styles.fact, { color: ink.text }]}>
                  {deviceFact(device, ownId, now)}
                </AppText>
                <PressableScale
                  onPress={() => openDevice(device.id)}
                  accessibilityLabel={`Open ${device.name}`}
                  style={[styles.open, { backgroundColor: ink.fill }]}>
                  <AppText variant="subhead" style={{ color: ink.text }}>
                    Open
                  </AppText>
                  <ChevronRight size={16} color={ink.text} strokeWidth={2} />
                </PressableScale>
              </View>
              {device.cpu_percent !== null ? (
                <DottedBar label="CPU" value={device.cpu_percent} />
              ) : null}
              {device.ram_percent !== null ? (
                <DottedBar label="RAM" value={device.ram_percent} />
              ) : null}
            </Animated.View>
          ) : null}
        </View>

        <View style={styles.devices}>
          {devices.map((entry) => {
            const on = entry.id === picked;
            return (
              <PressableScale
                key={entry.id}
                onPress={() => {
                  tapHaptic();
                  onPick(on ? null : entry.id);
                }}
                haptic={false}
                accessibilityLabel={spokenDevice(entry)}
                accessibilityHint="Shows its battery and load"
                accessibilityState={{ selected: on }}
                style={[
                  styles.device,
                  { borderColor: on ? ink.text : ink.line },
                  on && { backgroundColor: ink.text },
                  !entry.online && styles.offline,
                ]}>
                <AppText
                  variant="subhead"
                  numberOfLines={1}
                  style={{ color: on ? ink.inverse : ink.text }}>
                  {entry.name}
                </AppText>
              </PressableScale>
            );
          })}
        </View>
        {children}
      </View>
    </>
  );
}

const DOTS = 28;

/** "CPU ••••····· 23%", drawn with dots like the lion itself. */
function DottedBar({ label, value }: { label: string; value: number }) {
  const ink = useInk();
  const lit = Math.round((Math.min(100, Math.max(0, value)) / 100) * DOTS);
  return (
    <View
      style={styles.bar}
      accessible
      accessibilityLabel={`${label} ${Math.round(value)} percent`}>
      <AppText variant="subhead" weight="400" style={[styles.label, { color: ink.text }]}>
        {label}
      </AppText>
      <View style={styles.dots}>
        {Array.from({ length: DOTS }, (_, index) => (
          <View
            key={index}
            style={[styles.dot, { backgroundColor: index < lit ? '#FFB765' : ink.line }]}
          />
        ))}
      </View>
      <AppText variant="subhead" weight="400" style={[styles.value, { color: ink.text }]}>
        {Math.round(value)}%
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  title: {
    position: 'absolute',
    left: HOME_PADDING,
    right: HOME_PADDING,
    pointerEvents: 'none',
  },
  greeting: {
    fontSize: 26,
    lineHeight: 30,
    letterSpacing: -0.5,
  },
  hidden: {
    opacity: 0,
  },
  panel: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: HOME_PADDING,
    pointerEvents: 'box-none',
  },
  facts: {
    minHeight: 116,
    justifyContent: 'flex-end',
    marginBottom: 18,
    pointerEvents: 'box-none',
  },
  plainNumber: {
    alignItems: 'center',
    marginBottom: 24,
  },
  factRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  fact: {
    flex: 1,
  },
  open: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minHeight: 44,
    paddingLeft: 16,
    paddingRight: 10,
    borderRadius: 22,
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 10,
  },
  label: {
    width: 40,
  },
  dots: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  dot: {
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  value: {
    width: 44,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  devices: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 8,
  },
  device: {
    flexGrow: 1,
    flexBasis: '30%',
    minHeight: 48,
    paddingHorizontal: 6,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  offline: {
    opacity: 0.55,
  },
});
