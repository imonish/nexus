import { useQuery } from '@tanstack/react-query';
import { Image, Platform, View, type ImageStyle, type StyleProp } from 'react-native';

import { hubFile, type HubFile } from '@/lib/hub/files';

/** The browser can't add a token to an <img>, so there the photo is fetched first. */
async function load(url: string): Promise<HubFile> {
  const file = await hubFile(url);
  if (Platform.OS !== 'web' || !file.headers) return file;
  const response = await fetch(file.uri, { headers: file.headers });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return { uri: URL.createObjectURL(await response.blob()) };
}

/** A basket photo: from the hub (with this app's token), or a file on this phone in demo mode. */
export function BasketPhoto({
  url,
  style,
  label,
}: {
  url: string;
  style: StyleProp<ImageStyle>;
  /** For screen readers. Leave it out where the text beside it says the same. */
  label?: string;
}) {
  const photo = useQuery({
    queryKey: ['photo', url],
    queryFn: () => load(url),
    staleTime: Infinity,
    gcTime: Infinity,
  });
  if (!photo.data) return <View style={style} />;
  return (
    <Image
      source={photo.data}
      style={style}
      resizeMode="cover"
      accessible={label !== undefined}
      accessibilityLabel={label}
      accessibilityIgnoresInvertColors
    />
  );
}
