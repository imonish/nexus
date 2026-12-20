// NX-602: a small map with a pin, on the phone. OpenStreetMap's embed page in a WebView:
// free and without an API key. (PlaceMap.web.tsx is the browser version.)

import { View } from 'react-native';
import { WebView } from 'react-native-webview';

import { osmEmbedUrl } from './logic';
import { colors } from './ui';

export function PlaceMap({ latitude, longitude }: { latitude: number; longitude: number }) {
  return (
    <View
      style={{ height: 180, borderRadius: 10, overflow: 'hidden', backgroundColor: colors.border }}
      accessibilityLabel={`Map showing ${latitude.toFixed(4)}, ${longitude.toFixed(4)}`}
    >
      <WebView source={{ uri: osmEmbedUrl(latitude, longitude) }} scrollEnabled={false} />
    </View>
  );
}
