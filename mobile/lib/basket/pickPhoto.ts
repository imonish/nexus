import * as ImagePicker from 'expo-image-picker';

import type { UploadFile } from '@/lib/api/types';

export type PhotoSource = 'camera' | 'library';
export type PickResult =
  { kind: 'photo'; file: UploadFile } | { kind: 'denied' } | { kind: 'cancelled' };

/**
 * Takes or picks one photo for the basket. Photos are re-encoded as JPEG at
 * 70 % quality: plenty for the hub's vision model, and a few hundred KB
 * instead of several MB, so uploads over the tailnet stay quick. EXIF (which
 * can hold GPS) is not requested, so it isn't sent.
 */
export async function pickPhoto(source: PhotoSource): Promise<PickResult> {
  const permission =
    source === 'camera'
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) return { kind: 'denied' };

  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    quality: 0.7,
    exif: false,
    allowsEditing: false,
  };
  const result =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);
  const asset = result.canceled ? undefined : result.assets[0];
  if (!asset) return { kind: 'cancelled' };

  return {
    kind: 'photo',
    file: {
      uri: asset.uri,
      name: asset.fileName ?? `photo-${Date.now()}.jpg`,
      type: asset.mimeType ?? 'image/jpeg',
    },
  };
}
