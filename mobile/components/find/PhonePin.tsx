import { Smartphone } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { colors, withAlpha } from '@/constants/theme';

const SIZE = 44;

/** The phone's marker: an accent circle with a phone icon and a soft halo. */
export function PhonePin() {
  return (
    <View style={styles.halo}>
      <View style={styles.pin}>
        <Smartphone size={20} color={colors.onAccent} strokeWidth={2.2} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  halo: {
    width: SIZE + 16,
    height: SIZE + 16,
    borderRadius: (SIZE + 16) / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: withAlpha(colors.accent, 0.22),
  },
  pin: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
    borderWidth: 3,
    borderColor: colors.white,
  },
});
