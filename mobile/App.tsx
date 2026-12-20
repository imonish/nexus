// Nexus phone app v1 (Day 5): connect -> choose a PIN -> devices -> a laptop's task manager.

import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { HubClient } from './src/api';
import { DevicesScreen } from './src/DevicesScreen';
import { useLiveDevices } from './src/live';
import { ProcessesScreen } from './src/ProcessesScreen';
import { ConnectScreen, PinSetupScreen } from './src/SetupScreens';
import { forgetAll, loadConnection, loadPin, type StoredPin } from './src/storage';
import type { Connection } from './src/types';
import { colors } from './src/ui';

function Hub({ connection, pin, onForget }: { connection: Connection; pin: StoredPin; onForget: () => void }) {
  const client = useMemo(() => new HubClient(connection), [connection]);
  const { devices, mode, error, refresh } = useLiveDevices(client);
  const [openId, setOpenId] = useState<string | null>(null);
  const open = devices.find((d) => d.device_id === openId);

  if (open) {
    // The card's live data (online, apps) keeps flowing into the task manager.
    return <ProcessesScreen client={client} device={open} pin={pin} onBack={() => setOpenId(null)} />;
  }
  return (
    <DevicesScreen
      devices={devices}
      mode={mode}
      error={error}
      onRefresh={refresh}
      onOpen={setOpenId}
      onForget={onForget}
    />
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
