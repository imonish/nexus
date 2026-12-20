import { useQuery } from '@tanstack/react-query';
import * as ExpoLocation from 'expo-location';
import { router, useLocalSearchParams } from 'expo-router';
import { BellRing, MapPinOff, Navigation, Smartphone } from 'lucide-react-native';
import { useState } from 'react';
import { Linking, Platform, StyleSheet, View } from 'react-native';

import { useActionFlow } from '@/components/actions/ActionFlowProvider';
import { BatteryReadout } from '@/components/device/Vitals';
import { PhoneMap } from '@/components/find/PhoneMap';
import { QueryView } from '@/components/QueryView';
import { Screen } from '@/components/Screen';
import {
  AppText,
  EmptyState,
  GlassButton,
  GlassCard,
  GlassPill,
  Skeleton,
  useToast,
} from '@/components/ui';
import { radii, spacing } from '@/constants/theme';
import { ApiError } from '@/lib/api/errors';
import type { Device, Location } from '@/lib/api/types';
import { timeAgo } from '@/lib/format';
import { useDevices, useLocation } from '@/lib/hooks/queries';
import { useNow } from '@/lib/hooks/useNow';
import { useRefresh } from '@/lib/hooks/useRefresh';

const MAP_HEIGHT = 340;

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/more');
}

/** "No location yet": the phone hasn't shared one (404) or sharing is off. */
function isNoLocation(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || error.code === 'no_location');
}

/** Street and area names for a position, on phones only (the web has no geocoder). */
function usePlaceName(location: Location | undefined) {
  const lat = location?.lat;
  const lng = location?.lng;
  return useQuery({
    queryKey: ['place', lat?.toFixed(3), lng?.toFixed(3)],
    enabled: Platform.OS !== 'web' && lat !== undefined && lng !== undefined,
    staleTime: Infinity,
    retry: false,
    queryFn: async () => {
      const [place] = await ExpoLocation.reverseGeocodeAsync({
        latitude: lat ?? 0,
        longitude: lng ?? 0,
      });
      if (!place) return null;
      return [place.district ?? place.street ?? place.name, place.city].filter(Boolean).join(', ');
    },
  });
}

function directionsUrl({ lat, lng }: Location): string {
  return Platform.OS === 'ios'
    ? `maps:?q=${lat},${lng}`
    : `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
}

export default function FindPhoneScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const devices = useDevices();
  const phones = devices.data?.filter((device) => device.kind === 'phone') ?? [];
  const phone = phones.find((device) => device.id === id) ?? phones[0];
  const location = useLocation(phone?.id, Boolean(phone));
  const { refreshing, onRefresh } = useRefresh(() =>
    Promise.all([devices.refetch(), phone ? location.refetch() : null]),
  );

  return (
    <Screen
      title="Find my phone"
      subtitle={phone?.name}
      onBack={goBack}
      withTabBar={false}
      refreshing={refreshing}
      onRefresh={onRefresh}>
      <QueryView
        query={devices}
        errorTitle="Couldn't load your devices"
        loading={<Skeleton height={MAP_HEIGHT} radius={radii.card} />}
        isEmpty={() => !phone}
        empty={
          <EmptyState
            icon={Smartphone}
            title="No phone paired yet"
            message="Pair a phone with your hub and it shows up here."
          />
        }>
        {() =>
          phone ? (
            <QueryView
              query={location}
              errorTitle="Couldn't find your phone"
              loading={<Skeleton height={MAP_HEIGHT} radius={radii.card} />}
              loadingError={
                isNoLocation(location.error) ? (
                  <GlassCard padding={0}>
                    <EmptyState
                      icon={MapPinOff}
                      title="No location yet"
                      message={`Turn on "Share location" in Nexus > More on ${phone.name}.`}
                    />
                  </GlassCard>
                ) : undefined
              }>
              {(position) => <PhoneFound phone={phone} location={position} />}
            </QueryView>
          ) : null
        }
      </QueryView>
    </Screen>
  );
}

function PhoneFound({ phone, location }: { phone: Device; location: Location }) {
  const now = useNow();
  const toast = useToast();
  const { run } = useActionFlow();
  const place = usePlaceName(location);
  const [ringing, setRinging] = useState(false);

  const ring = () =>
    run(
      phone.id,
      { type: 'ring' },
      {
        onStarted: () => setRinging(true),
        onSettled: () => setRinging(false),
      },
    );

  const openDirections = () =>
    Linking.openURL(directionsUrl(location)).catch(() =>
      toast.show({ tone: 'error', message: "Couldn't open a maps app on this phone." }),
    );

  const coordinates = `${location.lat.toFixed(4)}, ${location.lng.toFixed(4)}`;

  return (
    <View style={styles.content}>
      <View style={styles.mapFrame}>
        <PhoneMap location={location} name={phone.name} style={styles.map} />
      </View>

      <GlassCard>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <AppText variant="headline" numberOfLines={2}>
              {place.data ? `Near ${place.data}` : coordinates}
            </AppText>
            <AppText variant="footnote" tone="secondary">
              {`Updated ${timeAgo(location.updated_at, now)} · accurate to ${location.accuracy_m} m`}
            </AppText>
          </View>
          <GlassPill
            label={phone.online ? 'Online' : 'Offline'}
            tone={phone.online ? 'success' : 'neutral'}
            size="sm"
          />
        </View>

        <BatteryReadout battery={phone.battery} style={styles.battery} />

        <View style={styles.buttons}>
          <GlassButton
            label={ringing ? 'Ringing…' : 'Ring'}
            icon={BellRing}
            variant="primary"
            loading={ringing}
            onPress={ring}
            accessibilityHint={`Plays a loud sound on ${phone.name}, even on silent`}
            fullWidth
          />
          <GlassButton
            label="Directions"
            icon={Navigation}
            onPress={openDirections}
            accessibilityHint="Opens your maps app"
            fullWidth
          />
        </View>
      </GlassCard>

      <AppText variant="footnote" tone="secondary" align="center" style={styles.note}>
        Ring plays a sound for up to a minute, even when the phone is on silent.
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: spacing.lg,
  },
  mapFrame: {
    height: MAP_HEIGHT,
    borderRadius: radii.card,
    overflow: 'hidden',
  },
  map: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  headerText: {
    flex: 1,
    gap: spacing.xxs,
  },
  battery: {
    marginTop: spacing.lg,
  },
  buttons: {
    gap: spacing.md,
    marginTop: spacing.xl,
  },
  note: {
    paddingHorizontal: spacing.lg,
  },
});
