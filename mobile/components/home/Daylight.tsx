import { Laptop, Smartphone, Zap } from 'lucide-react-native';
import {
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from 'react-native';

import { AppText, PressableScale } from '@/components/ui';
import { HOME_PADDING } from '@/constants/layout';
import type { Device } from '@/lib/api/types';
import { clockText } from '@/lib/lion/summary';

import { BatteryNumber } from './BatteryNumber';
import { deviceLines, spokenDevice } from './deviceText';
import { useInk } from './InkContext';
import { SunTrack } from './SunTrack';
import type { HomeViewProps } from './types';

type DaylightProps = HomeViewProps & {
  hour: number;
  onHour: (hour: number) => void;
  /** Back to the real time. */
  onNow: () => void;
  top: number;
  onTitleLayout: (event: LayoutChangeEvent) => void;
};

/** View B: big readable rows in a sheet, under a sun that follows the clock. */
export function Daylight(props: DaylightProps) {
  const { greeting, devices, bottomSpace, onPanelLayout, children } = props;
  const { hour, onHour, onNow, top, onTitleLayout } = props;
  const ink = useInk();
  const { width } = useWindowDimensions();
  const size = Math.min(40, Math.max(32, width * 0.094));

  return (
    <>
      <View style={[styles.title, { top }]} onLayout={onTitleLayout}>
        <AppText
          weight="500"
          accessibilityRole="header"
          maxFontSizeMultiplier={1.2}
          style={{ color: ink.text, fontSize: size, lineHeight: size * 1.1, letterSpacing: -1.2 }}>
          {greeting}
        </AppText>
        <View style={styles.now}>
          <AppText variant="callout" style={[styles.numbers, { color: ink.dim }]}>
            {clockText(hour)}
          </AppText>
          <SunTrack hour={hour} onHour={onHour} />
          <Pressable
            onPress={onNow}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Now"
            accessibilityHint="Moves the sun back to the real time"
            style={[styles.nowButton, { backgroundColor: ink.fill }]}>
            <AppText variant="footnote" weight="500" style={{ color: ink.text }}>
              Now
            </AppText>
          </Pressable>
        </View>
      </View>

      <View style={[styles.panel, { bottom: bottomSpace }]} onLayout={onPanelLayout}>
        <View style={[styles.sheet, { backgroundColor: ink.sheet }]}>
          {devices.map((device, index) => (
            <DeviceRow
              key={device.id}
              {...props}
              device={device}
              last={index === devices.length - 1}
            />
          ))}
          <View style={styles.scenes}>{children}</View>
        </View>
      </View>
    </>
  );
}

type DeviceRowProps = Pick<HomeViewProps, 'devices' | 'now' | 'ownId' | 'openDevice'> & {
  device: Device;
  last: boolean;
};

function DeviceRow({ device, devices, last, now, ownId, openDevice }: DeviceRowProps) {
  const ink = useInk();
  const { height } = useWindowDimensions();
  const tight = height < 760 || devices.length > 3;
  const Icon = device.kind === 'phone' ? Smartphone : Laptop;
  return (
    <PressableScale
      scaleTo={0.98}
      onPress={() => openDevice(device.id)}
      accessibilityLabel={spokenDevice(device)}
      style={[
        styles.row,
        { paddingVertical: tight ? 7 : 11, borderBottomColor: ink.line },
        last && styles.last,
        !device.online && styles.offline,
      ]}>
      <View style={[styles.icon, { backgroundColor: ink.fill }]}>
        <Icon size={20} color={ink.text} strokeWidth={1.8} />
      </View>
      <View style={styles.words}>
        <AppText variant="callout" weight="600" numberOfLines={1} style={{ color: ink.text }}>
          {device.name}
        </AppText>
        <AppText variant="footnote" numberOfLines={1} style={[styles.numbers, { color: ink.dim }]}>
          {deviceLines(device, ownId, now).join(' · ')}
        </AppText>
      </View>
      {device.battery?.charging ? <Zap size={15} color={ink.text} fill={ink.text} /> : null}
      <BatteryNumber battery={device.battery} size={tight ? 30 : 36} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  title: {
    position: 'absolute',
    left: HOME_PADDING,
    right: HOME_PADDING,
    pointerEvents: 'box-none',
  },
  now: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginTop: 2,
    pointerEvents: 'box-none',
  },
  numbers: {
    fontVariant: ['tabular-nums'],
  },
  nowButton: {
    minHeight: 32,
    paddingHorizontal: 12,
    borderRadius: 99,
    justifyContent: 'center',
  },
  panel: {
    position: 'absolute',
    left: 8,
    right: 8,
    pointerEvents: 'box-none',
  },
  sheet: {
    borderRadius: 28,
    paddingTop: 6,
    paddingHorizontal: 12,
    paddingBottom: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
  },
  last: {
    borderBottomWidth: 0,
  },
  offline: {
    opacity: 0.55,
  },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  words: {
    flex: 1,
  },
  scenes: {
    marginTop: 6,
  },
});
