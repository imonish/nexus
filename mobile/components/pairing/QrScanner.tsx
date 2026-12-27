import { CameraView, useCameraPermissions } from 'expo-camera';
import { ScanLine, Settings } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, View } from 'react-native';

import { AppText, GlassButton } from '@/components/ui';
import { colors, radii, spacing } from '@/constants/theme';
import { readQr, type JoinOffer } from '@/lib/hub/joinCode';

type QrScannerProps = {
  connecting: boolean;
  onScan: (offer: JoinOffer) => void;
};

/**
 * The camera inside the app. It opens by itself once the phone allows it, reads only QR codes,
 * and takes no picture. The first Nexus code it sees is handed over, once.
 */
export function QrScanner({ connecting, onScan }: QrScannerProps) {
  const [permission, requestPermission] = useCameraPermissions();
  const [strange, setStrange] = useState(false);
  // The camera reports the same code many times a second, faster than a re-render.
  const done = useRef(false);

  if (!permission) return <View style={styles.window} />;

  if (!permission.granted) {
    return (
      <View style={styles.block}>
        <GlassButton
          label={permission.canAskAgain ? 'Scan the QR code' : 'Allow the camera in Settings'}
          variant="primary"
          icon={permission.canAskAgain ? ScanLine : Settings}
          fullWidth
          onPress={() =>
            permission.canAskAgain ? void requestPermission() : void Linking.openSettings()
          }
        />
        <AppText variant="footnote" tone="secondary" align="center">
          The camera only reads the code. It takes no picture.
        </AppText>
      </View>
    );
  }

  const read = (text: string) => {
    if (done.current) return;
    const offer = readQr(text);
    if (!offer) {
      setStrange(true);
      return;
    }
    done.current = true;
    onScan(offer);
  };

  return (
    <View style={styles.block}>
      <View style={styles.window} accessible accessibilityLabel="Camera, looking for the QR code">
        {connecting ? (
          <ActivityIndicator color={colors.accent} size="large" />
        ) : (
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={({ data }) => read(data)}
          />
        )}
      </View>
      <AppText
        variant="footnote"
        tone={strange && !connecting ? 'danger' : 'secondary'}
        align="center"
        accessibilityLiveRegion="polite">
        {connecting
          ? 'Connecting to your laptop…'
          : strange
            ? 'That is not a Nexus code. Scan the one from “Pair a phone”.'
            : 'Point at the QR code. Tailscale must be on, on both devices.'}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  block: {
    gap: spacing.md,
  },
  window: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: radii.card,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.wash,
  },
});
