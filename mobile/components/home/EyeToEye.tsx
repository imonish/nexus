import { Zap } from 'lucide-react-native';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { AppText, PressableScale } from '@/components/ui';
import { HOME_PADDING } from '@/constants/layout';
import type { Device } from '@/lib/api/types';

import { BatteryNumber } from './BatteryNumber';
import { deviceLines, spokenDevice } from './deviceText';
import { useInk } from './InkContext';
import type { HomeViewProps } from './types';

/** More devices than this no longer fit side by side, so the row scrolls. */
const FIT = 3;

/** View A: the lion looks at you, with the devices side by side under it. */
export function EyeToEye(props: HomeViewProps) {
  const { greeting, summary, devices, bottomSpace, onPanelLayout, children } = props;
  const ink = useInk();
  const { width, height } = useWindowDimensions();
  const short = height < 700;
  const size = Math.min(42, Math.max(34, width * 0.1));
  const columns = devices.map((device, index) => (
    <DeviceColumn key={device.id} {...props} device={device} first={index === 0} width={width} />
  ));

  return (
    <View style={[styles.panel, { paddingBottom: bottomSpace }]} onLayout={onPanelLayout}>
      <AppText
        weight="500"
        accessibilityRole="header"
        maxFontSizeMultiplier={1.2}
        style={{ color: ink.text, fontSize: size, lineHeight: size * 1.1, letterSpacing: -1.2 }}>
        {greeting}
      </AppText>
      {short ? null : (
        <AppText variant="callout" style={{ color: ink.dim, marginTop: 6 }}>
          {summary}
        </AppText>
      )}
      {devices.length > FIT ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={[styles.row, short && styles.tight]}>
          {columns}
        </ScrollView>
      ) : (
        <View style={[styles.row, styles.columns, short && styles.tight]}>{columns}</View>
      )}
      {children}
    </View>
  );
}

type DeviceColumnProps = Pick<HomeViewProps, 'devices' | 'now' | 'ownId' | 'openDevice'> & {
  device: Device;
  first: boolean;
  width: number;
};

function DeviceColumn(props: DeviceColumnProps) {
  const { device, devices, first, width, now, ownId, openDevice } = props;
  const ink = useInk();
  const scrolls = devices.length > FIT;
  return (
    <PressableScale
      scaleTo={0.96}
      onPress={() => openDevice(device.id)}
      accessibilityLabel={spokenDevice(device)}
      accessibilityHint={
        device.kind === 'laptop' ? 'Opens controls and running apps' : 'Opens battery details'
      }
      style={[
        scrolls ? { width: (width - HOME_PADDING * 2) / 3.3 } : styles.column,
        first ? null : [styles.divided, { borderLeftColor: ink.line }],
        device.online ? null : styles.offline,
      ]}>
      <BatteryNumber
        narrow
        battery={device.battery}
        size={Math.min(54, Math.max(38, width * 0.126))}
      />
      <View style={styles.name}>
        <AppText variant="subhead" weight="600" numberOfLines={1} style={{ color: ink.text }}>
          {device.name}
        </AppText>
        {device.battery?.charging ? <Zap size={13} color={ink.text} fill={ink.text} /> : null}
      </View>
      {deviceLines(device, ownId, now).map((line) => (
        <AppText
          key={line}
          variant="footnote"
          numberOfLines={1}
          style={[styles.line, { color: ink.dim }]}>
          {line}
        </AppText>
      ))}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  panel: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: HOME_PADDING,
    pointerEvents: 'box-none',
  },
  row: {
    marginTop: 18,
    marginBottom: 16,
    flexGrow: 0,
  },
  tight: {
    marginVertical: 12,
  },
  columns: {
    flexDirection: 'row',
  },
  column: {
    flex: 1,
    minWidth: 0,
  },
  divided: {
    paddingLeft: 14,
    borderLeftWidth: 1,
  },
  offline: {
    opacity: 0.55,
  },
  name: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
    paddingRight: 16,
  },
  line: {
    fontVariant: ['tabular-nums'],
  },
});
