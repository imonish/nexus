// NX-602 in a browser: the same OpenStreetMap embed page, in an iframe (no WebView on web).

import { View } from 'react-native';

import { osmEmbedUrl } from './logic';
import { colors } from './ui';

export function PlaceMap({ latitude, longitude }: { latitude: number; longitude: number }) {
  return (
    <View style={{ height: 220, borderRadius: 10, overflow: 'hidden', backgroundColor: colors.border }}>
      <iframe
        title={`Map showing ${latitude.toFixed(4)}, ${longitude.toFixed(4)}`}
        src={osmEmbedUrl(latitude, longitude)}
        style={{ border: 0, width: '100%', height: '100%' }}
      />
    </View>
  );
}
