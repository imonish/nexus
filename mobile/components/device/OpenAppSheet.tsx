import { AppWindow } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { QueryView } from '@/components/QueryView';
import {
  AppText,
  BottomSheet,
  EmptyState,
  GlassSurface,
  PressableScale,
  Skeleton,
} from '@/components/ui';
import { spacing } from '@/constants/theme';
import type { AppInfo, Device } from '@/lib/api/types';
import { useApps } from '@/lib/hooks/queries';

type OpenAppSheetProps = {
  device: Device;
  visible: boolean;
  onClose: () => void;
  onPick: (app: AppInfo) => void;
};

const ICON_SIZE = 56;
const PLACEHOLDERS = [0, 1, 2, 3, 4, 5];

/**
 * Grid of the apps the hub can start on this laptop. Opening an app can't
 * lose any work, so it runs straight away without the PIN.
 */
export function OpenAppSheet({ device, visible, onClose, onPick }: OpenAppSheetProps) {
  // Only asks the hub for the list once the sheet is opened.
  const apps = useApps(device.id, visible);

  return (
    <BottomSheet visible={visible} onClose={onClose} title={`Open on ${device.name}`}>
      <QueryView
        query={apps}
        errorTitle="Couldn't load the app list"
        loading={
          <View style={styles.grid}>
            {PLACEHOLDERS.map((key) => (
              <View key={key} style={styles.cell}>
                <Skeleton width={ICON_SIZE} height={ICON_SIZE} radius={18} />
                <Skeleton width={52} height={10} />
              </View>
            ))}
          </View>
        }
        isEmpty={(list) => list.length === 0}
        empty={
          <EmptyState
            icon={AppWindow}
            title="No apps to open"
            message="Add apps to the hub's app list and they'll show up here."
          />
        }>
        {(list) => (
          <View style={styles.grid}>
            {list.map((app) => (
              <PressableScale
                key={app.id}
                onPress={() => onPick(app)}
                accessibilityLabel={`Open ${app.name}`}
                style={styles.cell}>
                <GlassSurface radius={18} blur={false} highlight style={styles.icon}>
                  <AppText variant="title" weight="300">
                    {app.name.charAt(0).toUpperCase()}
                  </AppText>
                </GlassSurface>
                <AppText variant="caption" align="center" numberOfLines={1}>
                  {app.name}
                </AppText>
              </PressableScale>
            ))}
          </View>
        )}
      </QueryView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: spacing.lg,
    paddingTop: spacing.xs,
  },
  cell: {
    width: '33.33%',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  icon: {
    width: ICON_SIZE,
    height: ICON_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
