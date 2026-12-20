// Nexus phone app (Day 5): connect -> choose a PIN -> devices -> a laptop's task manager.
// Day 6: if the hub says this app is a "phone", it is also the phone agent: it reports the
// phone's battery and place, and rings when the hub says so.

import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Platform, Text, View } from 'react-native';

import { HubClient } from './src/api';
import {
  type BackgroundState,
  disableBackgroundReports,
  enableBackgroundReports,
} from './src/background';
import { DevicesScreen } from './src/DevicesScreen';
import { useLiveDevices } from './src/live';
import { usePhoneAgent } from './src/phoneAgent';
import { ProcessesScreen } from './src/ProcessesScreen';
import { ConnectScreen, PinSetupScreen } from './src/SetupScreens';
import { forgetAll, loadConnection, loadPin, type StoredPin } from './src/storage';
import type { Connection } from './src/types';
import { Button, colors, styles } from './src/ui';

function RingingScreen({ visible, onStop }: { visible: boolean; onStop: () => void }) {
  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onStop}>
      <View style={[styles.screen, { justifyContent: 'center', alignItems: 'center', gap: 24 }]}>
        <Text style={[styles.title, { fontSize: 32 }]}>Ringing</Text>
        <Text style={[styles.text, { textAlign: 'center' }]}>
          Someone asked this phone to ring from Nexus.
        </Text>
        <Button label="Stop ringing" kind="danger" onPress={onStop} style={{ minWidth: 220 }} />
      </View>
    </Modal>
  );
}

function Hub({ connection, pin, onForget }: { connection: Connection; pin: StoredPin; onForget: () => void }) {
  const client = useMemo(() => new HubClient(connection), [connection]);
  const { devices, mode, error, refresh } = useLiveDevices(client);
  const [openId, setOpenId] = useState<string | null>(null);
  const open = devices.find((d) => d.device_id === openId);

  // Is this app the phone itself? Only then it reports (a browser never does).
  const [isPhone, setIsPhone] = useState(false);
  const [background, setBackground] = useState<BackgroundState | null>(null);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    client
      .me()
      .then((me) => setIsPhone(me.kind === 'phone'))
      .catch(() => setIsPhone(false));
  }, [client]);
  useEffect(() => {
    if (!isPhone) return;
    enableBackgroundReports()
      .then(setBackground)
      .catch(() => setBackground('not-allowed'));
  }, [isPhone]);
  const agent = usePhoneAgent(connection, isPhone);
  const forget = () => {
    disableBackgroundReports().catch(() => undefined);
    onForget();
  };

  // On every screen: a ring from the hub must always be stoppable.
  const ringing = <RingingScreen visible={agent.ringing} onStop={agent.stopRinging} />;

  if (open) {
    // The card's live data (online, apps) keeps flowing into the task manager.
    return (
      <>
        <ProcessesScreen client={client} device={open} pin={pin} onBack={() => setOpenId(null)} />
        {ringing}
      </>
    );
  }
  return (
    <>
      <DevicesScreen
        devices={devices}
        mode={mode}
        error={error}
        onRefresh={refresh}
        onOpen={setOpenId}
        onForget={forget}
        client={client}
        pin={pin}
        selfId={connection.deviceId}
        agent={
          isPhone
            ? { state: agent.state, locationAllowed: agent.locationAllowed, background }
            : null
        }
      />
      {ringing}
    </>
  );
}

export default function App() {
  const [ready, setReady] = useState(false);
  const [connection, setConnection] = useState<Connection | null>(null);
  const [pin, setPin] = useState<StoredPin | null>(null);

  useEffect(() => {
    Promise.all([loadConnection(), loadPin()])
      .then(([savedConnection, savedPin]) => {
        setConnection(savedConnection);
        setPin(savedPin);
      })
      .finally(() => setReady(true));
  }, []);

  const forget = async () => {
    await forgetAll();
    setConnection(null);
    setPin(null);
  };

  let screen;
  if (!ready) {
    screen = (
      <View style={{ flex: 1, justifyContent: 'center' }}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  } else if (!connection) {
    screen = <ConnectScreen onConnected={setConnection} />;
  } else if (!pin) {
    screen = <PinSetupScreen onDone={setPin} />;
  } else {
    screen = <Hub connection={connection} pin={pin} onForget={forget} />;
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <StatusBar style="light" />
      {screen}
    </View>
  );
}
