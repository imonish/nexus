import { DevSettings, Platform } from 'react-native';

import { DEFAULT_THEME, isThemeId, type ThemeId } from '@/constants/themes';
import { readPreference, writePreference } from '@/lib/preferences';

// A new key: the first start after the update shows the new Lion look, whatever was picked before.
const KEY = 'nexus.look';

/**
 * Reads the saved theme synchronously, before any screen is drawn.
 * It must be synchronous because every style sheet reads the colours once,
 * when its file first loads.
 */
export function readSavedTheme(): ThemeId {
  const value = readPreference(KEY);
  return isThemeId(value) ? value : DEFAULT_THEME;
}

/**
 * Saves the theme, then restarts the JavaScript so every style sheet is built
 * again with the new colours. Returns false when a restart isn't possible
 * (a release build), so the caller can ask the user to reopen the app.
 */
export function applyTheme(id: ThemeId): boolean {
  writePreference(KEY, id);
  if (Platform.OS === 'web') {
    globalThis.location?.reload();
    return true;
  }
  if (__DEV__) {
    DevSettings.reload();
    return true;
  }
  return false;
}
