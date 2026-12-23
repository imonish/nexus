import { DoorOpen, GraduationCap, House, MapPin } from 'lucide-react-native';
import { Fragment } from 'react';
import { StyleSheet, Switch } from 'react-native';

import { ListRow, RowDivider } from '@/components/ListRow';
import { SectionHeader } from '@/components/SectionHeader';
import { GlassCard, GlassPill, useToast } from '@/components/ui';
import { colors, spacing } from '@/constants/theme';
import type { PlaceEvent, PlaceName } from '@/lib/api/types';
import { formatClock } from '@/lib/format';
import { usePlaceEvents } from '@/lib/hooks/queries';
import { placesSupported, usePlaces } from '@/lib/places/geofence';

const PLACES = [
  { place: 'home', title: 'Home', icon: House },
  { place: 'college', title: 'College', icon: GraduationCap },
] as const;

/** "Left home", "Reached college". */
export function placeEventTitle({ event, place }: PlaceEvent): string {
  return `${event === 'left' ? 'Left' : 'Reached'} ${place}`;
}

/** Leaving home and reaching college, logged by the phone itself (NX-1204). */
export function PlacesCard({ date }: { date: string }) {
  const toast = useToast();
  const events = usePlaceEvents(date).data ?? [];
  const { spots, enabled, busy, setHere, turnOn, turnOff } = usePlaces();
  if (!placesSupported && events.length === 0) return null;

  const save = async (place: PlaceName, title: string) => {
    const result = await setHere(place);
    if (result === 'saved') {
      toast.show({ tone: 'success', message: `${title} is where you are now.` });
    } else {
      toast.show({
        tone: 'error',
        message:
          result === 'denied'
            ? 'Nexus needs your location for this. Allow it in Settings.'
            : "Couldn't find where you are. Is location switched on?",
      });
    }
  };

  const toggle = async (on: boolean) => {
    if (!on) return turnOff();
    const result = await turnOn();
    if (result === 'on') return;
    toast.show({
      tone: 'error',
      message:
        result === 'denied'
          ? 'Choose “Allow all the time” for Nexus in the location settings.'
          : "Couldn't start. Is location switched on?",
    });
  };

  return (
    <>
      <SectionHeader title="Places" />
      <GlassCard padding={0}>
        {events.map((event, index) => (
          <Fragment key={`${event.at}-${event.place}`}>
            {index > 0 ? <RowDivider /> : null}
            <ListRow
              icon={event.event === 'left' ? DoorOpen : MapPin}
              title={placeEventTitle(event)}
              subtitle={formatClock(event.at)}
            />
          </Fragment>
        ))}
        {placesSupported ? (
          <>
            {events.length > 0 ? <RowDivider /> : null}
            {PLACES.map(({ place, title, icon }) => (
              <Fragment key={place}>
                <ListRow
                  icon={icon}
                  iconTone="success"
                  title={title}
                  subtitle={spots[place] ? 'Saved on this phone only' : 'Not set yet'}
                  right={
                    <GlassPill
                      label={spots[place] ? 'Change to here' : 'I’m here now'}
                      size="sm"
                      disabled={busy}
                      onPress={() => void save(place, title)}
                    />
                  }
                />
                <RowDivider />
              </Fragment>
            ))}
            <ListRow
              icon={MapPin}
              iconTone="warning"
              title="Log leaving and arriving"
              subtitle={
                Object.keys(spots).length === 0
                  ? 'Set home or college first'
                  : 'Your hub learns when, never where'
              }
              right={
                <Switch
                  value={enabled}
                  disabled={busy || (!enabled && Object.keys(spots).length === 0)}
                  onValueChange={(on) => void toggle(on)}
                  trackColor={{ false: colors.glass.track, true: colors.accent }}
                  thumbColor={colors.white}
                  accessibilityLabel="Log leaving and arriving"
                  style={styles.switch}
                />
              }
            />
          </>
        ) : null}
      </GlassCard>
    </>
  );
}

const styles = StyleSheet.create({
  switch: {
    marginLeft: spacing.sm,
  },
});
