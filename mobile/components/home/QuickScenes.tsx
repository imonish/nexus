import { Play } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { useActionFlow } from '@/components/actions/ActionFlowProvider';
import { AppText, PressableScale, Skeleton } from '@/components/ui';
import { sceneLook } from '@/constants/scenes';
import type { Device, SceneInfo } from '@/lib/api/types';
import { useLion } from '@/lib/lion/store';

import { useInk } from './InkContext';

/** More than this in one row would leave no room for the names. */
const PER_ROW = 4;
const RADIUS = 18;

type QuickScenesProps = {
  /** Undefined while the device list is still loading. */
  devices: Device[] | undefined;
  /** The scenes set on the hub. Undefined while loading, or if the hub can't be reached. */
  scenes: SceneInfo[] | undefined;
  loading: boolean;
};

/**
 * One-tap presets from the hub. They run on the first laptop that is online,
 * and the light on the lion changes to match once the hub has started one.
 */
export function QuickScenes({ devices, scenes, loading }: QuickScenesProps) {
  const { run } = useActionFlow();
  const [busy, setBusy] = useState<string | null>(null);
  const ink = useInk();
  const active = useLion((state) => state.scene);
  const setScene = useLion((state) => state.setScene);
  const target = devices?.find((device) => device.kind === 'laptop' && device.online);

  if (!loading && !scenes?.length) return null;

  const start = async (scene: SceneInfo) => {
    if (!target) return;
    setBusy(scene.id);
    await run(
      target.id,
      { type: 'scene', params: { scene: scene.id } },
      {
        onStarted: () => setScene(scene.id),
        onSettled: (outcome) => {
          if (outcome === 'failed') setScene(active);
        },
      },
    );
    setBusy(null);
  };

  const rows: SceneInfo[][] = [];
  for (let i = 0; i < (scenes?.length ?? 0); i += PER_ROW) {
    rows.push(scenes!.slice(i, i + PER_ROW));
  }

  if (!scenes) return <Skeleton height={60} radius={RADIUS} />;
  return (
    <View style={styles.rows}>
      {rows.map((row) => (
        <View key={row[0].id} style={styles.row}>
          {row.map((scene) => (
            <SceneTile
              key={scene.id}
              scene={scene}
              where={target ? `on ${target.name}` : null}
              wide={row.length === 1}
              active={active === scene.id}
              loading={busy === scene.id}
              disabled={!target || busy !== null}
              onPress={() => void start(scene)}
            />
          ))}
        </View>
      ))}
      {devices && !target ? (
        <AppText variant="footnote" style={{ color: ink.dim }}>
          No laptop online
        </AppText>
      ) : null}
    </View>
  );
}

type SceneTileProps = {
  scene: SceneInfo;
  /** "on Legion", or null while no laptop is online. */
  where: string | null;
  /** Alone in its row: there is room to say what it does. */
  wide: boolean;
  /** The last scene that ran, which the lion's light shows. */
  active: boolean;
  loading: boolean;
  disabled: boolean;
  onPress: () => void;
};

function SceneTile({ scene, where, wide, active, loading, disabled, onPress }: SceneTileProps) {
  const { label, icon: Icon } = sceneLook(scene.id);
  const ink = useInk();
  const color = active ? ink.inverse : ink.text;
  const icon = loading ? (
    <ActivityIndicator size="small" color={color} />
  ) : (
    <Icon size={20} color={color} strokeWidth={1.8} />
  );
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      scaleTo={0.95}
      accessibilityRole="button"
      accessibilityLabel={`${label} scene`}
      accessibilityHint={[...scene.steps, where].filter(Boolean).join(', ')}
      accessibilityState={{ disabled, busy: loading, selected: active }}
      style={[
        wide ? styles.wideTile : styles.tile,
        { backgroundColor: active ? ink.text : ink.fill },
      ]}>
      {icon}
      {wide ? (
        <>
          <View style={styles.words}>
            <AppText variant="subhead" numberOfLines={1} style={{ color }}>
              {where ? `${label} ${where}` : label}
            </AppText>
            <AppText
              variant="footnote"
              numberOfLines={1}
              style={{ color: active ? ink.inverse : ink.dim }}>
              {scene.steps.join(' · ')}
            </AppText>
          </View>
          <Play size={16} color={color} strokeWidth={1.8} />
        </>
      ) : (
        <AppText variant="footnote" weight="500" numberOfLines={1} style={{ color }}>
          {label}
        </AppText>
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  rows: {
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    gap: 8,
  },
  tile: {
    flex: 1,
    minWidth: 0,
    minHeight: 60,
    borderRadius: RADIUS,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 2,
  },
  wideTile: {
    flex: 1,
    minHeight: 60,
    borderRadius: RADIUS,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
  },
  words: {
    flex: 1,
  },
});
