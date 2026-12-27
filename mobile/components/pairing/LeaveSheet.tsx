import { useMutation } from '@tanstack/react-query';
import { StyleSheet, View } from 'react-native';

import { AppText, BottomSheet, GlassButton, useToast } from '@/components/ui';
import { spacing } from '@/constants/theme';
import { errorHaptic } from '@/lib/haptics';
import { usePlaces } from '@/lib/places/geofence';
import { useSession } from '@/lib/store/session';

type LeaveSheetProps = {
  visible: boolean;
  onClose: () => void;
};

/**
 * Asks before the phone forgets its hub, or leaves demo mode. Both end on the pairing screen:
 * clearing the session flips the gate in the root layout, so there is nothing to navigate by hand.
 */
export function LeaveSheet({ visible, onClose }: LeaveSheetProps) {
  const demoMode = useSession((state) => state.demoMode);
  const reset = useSession((state) => state.reset);
  const toast = useToast();
  const leave = useMutation({
    mutationFn: async () => {
      // Without a hub there is nobody to log for, so Android must stop watching home and college.
      await usePlaces.getState().turnOff();
      await reset();
    },
    onError: () => {
      errorHaptic();
      toast.show({ tone: 'error', message: "Couldn't reset this phone. Try again." });
    },
  });

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      dismissible={!leave.isPending}
      title={demoMode ? 'Connect your real laptop?' : 'Unpair this phone?'}>
      <View style={styles.body}>
        <AppText variant="callout" tone="secondary">
          {demoMode
            ? 'You see sample data now. The sample data and the demo PIN are removed, then you scan the QR code on your laptop.'
            : 'This phone forgets the hub address, its access key and your PIN. You can pair it again any time with a new code from the hub.'}
        </AppText>
        <View style={styles.buttons}>
          <GlassButton
            label="Cancel"
            onPress={onClose}
            disabled={leave.isPending}
            style={styles.button}
          />
          <GlassButton
            label={demoMode ? 'Connect' : 'Unpair'}
            variant={demoMode ? 'primary' : 'danger'}
            loading={leave.isPending}
            onPress={() => leave.mutate()}
            style={styles.button}
          />
        </View>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: {
    gap: spacing.xl,
  },
  buttons: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  button: {
    flex: 1,
  },
});
