import { Play } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { useActionFlow } from '@/components/actions/ActionFlowProvider';
import { SectionHeader } from '@/components/SectionHeader';
import { AppText, GlassSurface, PressableScale, Skeleton } from '@/components/ui';
import { sceneLook } from '@/constants/scenes';
import { colors, radii, spacing, withAlpha } from '@/constants/theme';
import type { Device, SceneInfo } from '@/lib/api/types';

/** More than this in one row would leave no room for the names. */
const PER_ROW = 4;

type QuickScenesProps = {
  /** Undefined while the device list is still loading. */
  devices: Device[] | undefined;
  /** The scenes set on the hub. Undefined while loading, or if the hub can't be reached. */
  scenes: SceneInfo[] | undefined;
  loading: boolean;
};

/** One-tap presets from the hub. They run on the first laptop that is online. */
export function QuickScenes({ devices, scenes, loading }: QuickScenesProps) {
  const { run } = useActionFlow();
  const [busy, setBusy] = useState<string | null>(null);
  const target = devices?.find((device) => device.kind === 'laptop' && device.online);

  if (!loading && !scenes?.length) return null;

  const start = async (scene: SceneInfo) => {
    if (!target) return;
    setBusy(scene.id);
    await run(target.id, { type: 'scene', params: { scene: scene.id } });
    setBusy(null);
  };

  const rows: SceneInfo[][] = [];
  for (let i = 0; i < (scenes?.length ?? 0); i += PER_ROW) {
    rows.push(scenes!.slice(i, i + PER_ROW));
  }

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
      {scenes ? (
        <View style={styles.rows}>
          {rows.map((row) => (
            <View key={row[0].id} style={styles.row}>
              {row.map((scene) => (
                <SceneTile
                  key={scene.id}
                  scene={scene}
                  wide={row.length === 1}
                  loading={busy === scene.id}
                  disabled={!target || busy !== null}
                  onPress={() => void start(scene)}
                />
              ))}
            </View>
          ))}
        </View>
      ) : (
        <Skeleton height={76} radius={radii.card - 6} />
      )}
    </View>
  );
}

type SceneTileProps = {
  scene: SceneInfo;
  /** Alone in its row: there is room to say what it does. */
  wide: boolean;
  loading: boolean;
  disabled: boolean;
  onPress: () => void;
};

function SceneTile({ scene, wide, loading, disabled, onPress }: SceneTileProps) {
  const { label, icon: Icon, tint } = sceneLook(scene.id);
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={`${label} scene`}
      accessibilityHint={scene.steps.join(', ')}
      accessibilityState={{ disabled, busy: loading }}
      style={styles.tileWrap}>
      <GlassSurface
        radius={radii.card - 6}
        style={[wide ? styles.wideTile : styles.tile, disabled && !loading && styles.dim]}>
        <View style={[styles.iconCircle, { backgroundColor: withAlpha(tint, 0.18) }]}>
          {loading ? (
            <ActivityIndicator size="small" color={tint} />
          ) : (
            <Icon size={20} color={tint} strokeWidth={2} />
          )}
        </View>
        {wide ? (
          <>
            <View style={styles.words}>
              <AppText variant="callout" weight="600" numberOfLines={1}>
                {label}
              </AppText>
              <AppText variant="footnote" tone="secondary" numberOfLines={2}>
                {scene.steps.join(' · ')}
              </AppText>
            </View>
            <Play size={18} color={colors.textTertiary} strokeWidth={2} />
          </>
        ) : (
          <AppText variant="footnote" weight="600" numberOfLines={1}>
            {label}
          </AppText>
        )}
      </GlassSurface>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  rows: {
    gap: spacing.md,
  },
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
  wideTile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
  },
  words: {
    flex: 1,
    gap: 2,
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
