import { createElement } from 'react';
import { StyleSheet, View } from 'react-native';

import { colors } from '@/constants/theme';
import { osmEmbedUrl } from '@/lib/hub/logic';

import { zoomFor, type PhoneMapProps } from './types';

/** The browser version of PhoneMap: the same OpenStreetMap embed page, in an iframe. */
export function PhoneMap({ location, name, style }: PhoneMapProps) {
  const { lat, lng, accuracy_m: accuracy } = location;
  return (
    <View style={[styles.root, style]}>
      {createElement('iframe', {
        title: `Map showing where ${name} is, accurate to ${accuracy} metres`,
        src: osmEmbedUrl(lat, lng, zoomFor(accuracy)),
        style: { border: 0, width: '100%', height: '100%' },
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    overflow: 'hidden',
    backgroundColor: colors.glass.fallbackStrong,
  },
});
