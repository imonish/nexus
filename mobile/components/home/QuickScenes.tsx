import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { useActionFlow } from '@/components/actions/ActionFlowProvider';
import { SectionHeader } from '@/components/SectionHeader';
import { AppText, GlassSurface, PressableScale } from '@/components/ui';
import { SCENES, type Scene, type SceneId } from '@/constants/scenes';
import { colors, radii, spacing, withAlpha } from '@/constants/theme';
import type { Device } from '@/lib/api/types';

type QuickScenesProps = {
  /** Undefined while the device list is still loading. */
  devices: Device[] | undefined;
};

/** One-tap presets. They run on the first laptop that is online. */
export function QuickScenes({ devices }: QuickScenesProps) {
  const { run } = useActionFlow();
  const [busy, setBusy] = useState<SceneId | null>(null);
  const target = devices?.find((device) => device.kind === 'laptop' && device.online);

  const start = async (scene: Scene) => {
    if (!target) return;
    setBusy(scene.id);
    await run(
      target.id,
      { type: 'scene', params: { scene: scene.id } },
      { confirmLabel: `Run ${scene.label}` },
    );
    setBusy(null);
  };

  return (
    <View>
      <SectionHeader
        title="Quick scenes"
        first
        right={
          devices ? (
            <AppText variant="footnote" tone="tertiary">
              {target ? `on ${target.name}` : 'No laptop online'}
            </AppText>
          ) : undefined
        }
      />
      <View style={styles.row}>
        {SCENES.map((scene) => (
          <SceneTile
            key={scene.id}
            scene={scene}
            loading={busy === scene.id}
            disabled={!target || busy !== null}
            onPress={() => void start(scene)}
          />
        ))}
      </View>
    </View>
  );
}

function SceneTile({
  scene,
  loading,
  disabled,
  onPress,
}: {
  scene: Scene;
  loading: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const Icon = scene.icon;
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={`${scene.label} scene`}
      accessibilityHint={scene.hint}
      accessibilityState={{ disabled, busy: loading }}
      style={styles.tileWrap}>
      <GlassSurface
        radius={radii.card - 6}
        style={[styles.tile, disabled && !loading && styles.dim]}>
        <View style={[styles.iconCircle, { backgroundColor: withAlpha(scene.tint, 0.18) }]}>
          {loading ? (
            <ActivityIndicator size="small" color={scene.tint} />
          ) : (
            <Icon size={20} color={scene.tint} strokeWidth={2} />
          )}
        </View>
        <AppText variant="footnote" weight="600" numberOfLines={1}>
          {scene.label}
        </AppText>
      </GlassSurface>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  tileWrap: {
    flex: 1,
    minWidth: 0,
  },
  tile: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.xs,
  },
  dim: {
    opacity: 0.45,
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.glass.border,
  },
});
