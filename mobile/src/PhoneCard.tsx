// Day 6: a phone's card. Battery (NX-601), where it last was on a map (NX-602), and a Ring
// button (NX-603) that asks for the PIN first, like every control action (NX-504).

import { useState } from 'react';
import { Linking, Platform, Text, View } from 'react-native';

import { HubClient, HubError } from './api';
import { ConfirmSheet, type ConfirmRequest } from './ConfirmSheet';
import { batteryLabel, mapsLink, placeLabel, timeAgo } from './logic';
import { PlaceMap } from './PlaceMap';
import type { StoredPin } from './storage';
import type { DeviceSummary, PhoneReport } from './types';
import { Banner, Button, colors, styles } from './ui';

const RING_SECONDS = 30;

export function PhoneCard({
  device,
  report,
  client,
  pin,
  isThisPhone,
}: {
  device: DeviceSummary;
  report: PhoneReport | null;
  client: HubClient;
  pin: StoredPin;
  isThisPhone: boolean;
}) {
  const [sheet, setSheet] = useState<ConfirmRequest | null>(null);
  const [notice, setNotice] = useState<{ text: string; tone: 'good' | 'danger' } | null>(null);
  const where = report?.location ?? null;

  const ring = async () => {
    try {
      const result = await client.requestAction(device.device_id, {
        action: 'ring_phone',
        seconds: RING_SECONDS,
      });
      const ok = result.state === 'done';
      setNotice({ text: result.message || result.summary, tone: ok ? 'good' : 'danger' });
    } catch (e) {
      const offline = e instanceof HubError && e.status === 503;
      setNotice({
        text: offline
          ? `${device.device_id} is not connected now, so it cannot ring. Its last place is on the map.`
          : e instanceof HubError
            ? e.message
            : String(e),
        tone: 'danger',
      });
    }
    setSheet(null);
  };

  return (
    <View style={[styles.card, { gap: 8 }]}>
      <View style={[styles.row, { justifyContent: 'space-between' }]}>
        <Text style={[styles.title, { fontSize: 20 }]}>
          {device.device_id}
          {isThisPhone ? <Text style={styles.muted}>  (this phone)</Text> : null}
        </Text>
        <View style={styles.row}>
          <View
            style={{
              width: 10,
              height: 10,
              borderRadius: 5,
              backgroundColor: device.online ? colors.good : colors.muted,
            }}
          />
          <Text style={styles.muted}>{device.online ? 'Online' : 'Offline'}</Text>
        </View>
      </View>
      <Text style={styles.muted}>
        {report?.model || 'phone'} · last report {timeAgo(device.last_seen)}
        {report?.background ? ' (sent in the background)' : ''}
      </Text>
      <Text style={styles.text}>Battery: {batteryLabel(device)}</Text>
      {report ? <Text style={styles.text}>Place: {placeLabel(report)}</Text> : null}
      {where ? (
        <>
          <Text style={styles.muted}>Measured {timeAgo(where.located_at)}</Text>
          <PlaceMap latitude={where.latitude} longitude={where.longitude} />
        </>
      ) : null}
      {notice ? <Banner text={notice.text} tone={notice.tone} /> : null}
      <View style={[styles.row, { flexWrap: 'wrap' }]}>
        <Button
          label="Ring"
          onPress={() => {
            setNotice(null);
            setSheet({
              title: `Ring ${device.device_id}?`,
              summary: `It plays a loud alarm and vibrates for ${RING_SECONDS} s.`,
              confirmLabel: 'Ring',
            });
          }}
          disabled={!device.online}
          style={{ flex: 1 }}
        />
        {where ? (
          <Button
            label="Open in Maps"
            kind="plain"
            onPress={() =>
              Linking.openURL(mapsLink(where.latitude, where.longitude, Platform.OS === 'web'))
            }
            style={{ flex: 1 }}
          />
        ) : null}
      </View>
      <ConfirmSheet request={sheet} pin={pin} onConfirm={ring} onCancel={() => setSheet(null)} />
    </View>
  );
}
