import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { colors } from '@/constants/theme';
import { osmEmbedUrl } from '@/lib/hub/logic';

import { zoomFor, type PhoneMapProps } from './types';

/**
 * The phone's place on an OpenStreetMap map (NX-602): free, no API key, unlike Google Maps.
 * OpenStreetMap's own embed page runs in a WebView, with a pin on the phone.
 * (PhoneMap.web.tsx is the browser version.)
 */
export function PhoneMap({ location, name, style }: PhoneMapProps) {
  const { lat, lng, accuracy_m: accuracy } = location;
  return (
    <View
      style={[styles.root, style]}
      accessible
      accessibilityLabel={`Map showing where ${name} is, accurate to ${accuracy} metres`}>
      <WebView
        // A new place means a new page: the key makes React swap it cleanly.
        key={`${lat.toFixed(5)},${lng.toFixed(5)}`}
        source={{ uri: osmEmbedUrl(lat, lng, zoomFor(accuracy)) }}
        originWhitelist={['https://www.openstreetmap.org']}
        scrollEnabled={false}
        setSupportMultipleWindows={false}
        // Android draws a WebView blank (white) inside a rounded, clipped card unless it has
        // its own layer, and an opacity just under 1 forces one.
        androidLayerType="hardware"
        style={styles.web}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    overflow: 'hidden',
    backgroundColor: colors.glass.fallbackStrong,
  },
  web: {
    flex: 1,
    opacity: 0.99,
    backgroundColor: 'transparent',
  },
});
