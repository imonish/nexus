import { AppWindow, Lock, Power, type LucideIcon } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { useActionFlow } from '@/components/actions/ActionFlowProvider';
import { SectionHeader } from '@/components/SectionHeader';
import { AppText, GlassCard, GlassSurface, PressableScale } from '@/components/ui';
import { colors, motion, spacing, withAlpha } from '@/constants/theme';
import type { AppInfo, Device } from '@/lib/api/types';

import { OpenAppSheet } from './OpenAppSheet';

type GuardedAction = 'lock' | 'shutdown';

/**
 * Open an app, lock, or shut down a laptop. Whether an action needs the PIN
 * is the hub's call: risky ones come back as "needs confirmation" and the
 * shared confirm sheet takes over.
 */
export function DeviceControls({ device }: { device: Device }) {
  const { run } = useActionFlow();
  const [asking, setAsking] = useState<GuardedAction | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const offline = !device.online;

  const runGuarded = async (type: GuardedAction) => {
    setAsking(type);
    await run(
      device.id,
      { type },
      type === 'lock' ? { confirmLabel: 'Lock' } : { confirmLabel: 'Shut down', destructive: true },
    );
    setAsking(null);
  };

  const openApp = (app: AppInfo) => {
    setPickerOpen(false);
    // Start once the picker has slid away, so two sheets never overlap
    // (iOS can't show a new sheet while another one is closing).
    setTimeout(() => {
      void run(device.id, { type: 'open_app', params: { app_id: app.id, name: app.name } });
    }, motion.base);
  };

  return (
    <>
      <SectionHeader title="Controls" />
      <GlassCard padding={spacing.lg}>
        <View style={styles.row}>
          <ControlButton
            icon={AppWindow}
            label="Open app"
            onPress={() => setPickerOpen(true)}
            disabled={offline}
          />
          <ControlButton
            icon={Lock}
            label="Lock"
            onPress={() => void runGuarded('lock')}
            loading={asking === 'lock'}
            disabled={offline}
          />
          <ControlButton
            icon={Power}
            label="Shut down"
            danger
            onPress={() => void runGuarded('shutdown')}
            loading={asking === 'shutdown'}
            disabled={offline}
          />
        </View>
        {offline ? (
          <AppText variant="footnote" tone="secondary" align="center" style={styles.note}>
            Controls come back when {device.name} is online.
          </AppText>
        ) : null}
      </GlassCard>
      <OpenAppSheet
        device={device}
        visible={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onPick={openApp}
      />
    </>
  );
}

type ControlButtonProps = {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  /** Red icon, for actions that can lose work. */
  danger?: boolean;
  /** Spinner while the hub answers; taps are ignored meanwhile. */
  loading?: boolean;
  disabled?: boolean;
};

/** Round glass button with its name underneath; the whole tile is the touch target. */
function ControlButton({
  icon: Icon,
  label,
  onPress,
  danger = false,
  loading = false,
  disabled = false,
}: ControlButtonProps) {
  return (
    <PressableScale
      onPress={loading ? undefined : onPress}
      disabled={disabled}
      accessibilityLabel={label}
      accessibilityState={{ busy: loading }}
      style={styles.control}>
      <GlassSurface
        radius={28}
        blur={false}
        highlight
        fillColor={danger ? withAlpha(colors.danger, 0.16) : undefined}
        style={styles.circle}>
        {loading ? (
          <ActivityIndicator size="small" color={colors.text} />
        ) : (
          <Icon size={22} color={danger ? colors.danger : colors.text} strokeWidth={2} />
        )}
      </GlassSurface>
      <AppText variant="caption" tone="secondary" numberOfLines={1}>
        {label}
      </AppText>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'space-around',
  },
  control: {
    alignItems: 'center',
    gap: spacing.sm,
    minWidth: 80,
  },
  circle: {
    width: 56,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
  },
  note: {
    marginTop: spacing.md,
  },
});
