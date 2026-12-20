import { StyleSheet } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { ConnectStep } from '@/components/pairing/ConnectStep';
import { PinSetupStep } from '@/components/pairing/PinSetupStep';
import { motion } from '@/constants/theme';
import { useSession } from '@/lib/store/session';

/**
 * The only screen before setup is done.
 * Step 1: connect to the hub (or choose demo mode). Step 2: create the PIN.
 */
export default function PairingScreen() {
  const connected = useSession((state) => state.paired || state.demoMode);

  return (
    <Animated.View
      key={connected ? 'pin' : 'connect'}
      entering={FadeIn.duration(motion.base)}
      style={styles.root}>
      {connected ? <PinSetupStep /> : <ConnectStep />}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
