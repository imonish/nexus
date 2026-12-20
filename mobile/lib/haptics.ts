import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

/**
 * Small wrappers around expo-haptics.
 * On Android we use `performAndroidHapticsAsync`: it feels like system haptics
 * and does not need the VIBRATE permission. Failures are ignored on purpose,
 * because haptics are a nice-to-have and must never crash a screen.
 */
function ignore(): void {}

export function tapHaptic(): void {
  if (Platform.OS === 'android') {
    Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Virtual_Key).catch(ignore);
  } else if (Platform.OS === 'ios') {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(ignore);
  }
}

export function selectionHaptic(): void {
  if (Platform.OS === 'android') {
    Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Segment_Tick).catch(ignore);
  } else if (Platform.OS === 'ios') {
    Haptics.selectionAsync().catch(ignore);
  }
}

export function successHaptic(): void {
  if (Platform.OS === 'android') {
    Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Confirm).catch(ignore);
  } else if (Platform.OS === 'ios') {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(ignore);
  }
}

export function errorHaptic(): void {
  if (Platform.OS === 'android') {
    Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Reject).catch(ignore);
  } else if (Platform.OS === 'ios') {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(ignore);
  }
}
