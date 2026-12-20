// First run: connect to the hub, then choose a PIN (NX-504).

import { useState } from 'react';
import { Platform, ScrollView, Text } from 'react-native';

import { HubClient, HubError } from './api';
import { normalizeHubUrl, pinProblem } from './logic';
import { makePin } from './pin';
import { saveConnection, savePin, type StoredPin } from './storage';
import type { Connection } from './types';
import { Banner, Button, Field, Screen, styles, Title } from './ui';

export function ConnectScreen({ onConnected }: { onConnected: (c: Connection) => void }) {
  const [hubUrl, setHubUrl] = useState('http://');
  const [deviceId, setDeviceId] = useState(Platform.OS === 'web' ? 'browser' : 'phone');
  const [token, setToken] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // On the Android phone the app is a "phone": it also reports battery and place (Day 6).
  const pairCommand = Platform.OS === 'web' ? 'browser --kind app' : 'phone --kind phone';

  const connect = async () => {
    const url = normalizeHubUrl(hubUrl);
    if (!url) {
      setProblem('The hub address looks like http://legion:8000');
      return;
    }
    const connection = { hubUrl: url, deviceId: deviceId.trim().toLowerCase(), token: token.trim() };
    setBusy(true);
    setProblem(null);
    try {
      await new HubClient(connection).devices(); // proves the address and the token
      await saveConnection(connection);
      onConnected(connection);
    } catch (e) {
      const message = e instanceof HubError ? e.message : String(e);
      setProblem(
        e instanceof HubError && e.status === 401
          ? 'The hub did not accept this device id and token. Pair the app again on the Legion.'
          : e instanceof HubError && e.status === 403
            ? 'This token belongs to a laptop. Pair this app with --kind phone (or --kind app in a browser).'
            : message,
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Title sub="Pair this app once. Everything goes over Tailscale.">Connect to your hub</Title>
        <Text style={[styles.muted, { marginBottom: 16 }]}>
          On the Legion, run:{'\n'}.\.venv\Scripts\python.exe scripts\pair_device.py {pairCommand}
          {'\n'}and type the token it prints below.
        </Text>
        <Field
          label="Hub address"
          value={hubUrl}
          onChangeText={setHubUrl}
          placeholder="http://legion:8000"
          keyboardType="url"
        />
        <Field label="This app's device id" value={deviceId} onChangeText={setDeviceId} />
        <Field label="Token" value={token} onChangeText={setToken} secureTextEntry placeholder="from pair_device.py" />
        {problem ? <Banner text={problem} tone="danger" /> : null}
        <Button label="Connect" onPress={connect} busy={busy} disabled={!token.trim()} />
      </ScrollView>
    </Screen>
  );
}

export function PinSetupScreen({ onDone }: { onDone: (pin: StoredPin) => void }) {
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const digits = (text: string) => text.replace(/\D/g, '').slice(0, 8);

  const save = async () => {
    const issue = pinProblem(first);
    if (issue) return setProblem(issue);
    if (first !== second) return setProblem('The two PINs are different');
    const stored = await makePin(first);
    await savePin(stored);
    onDone(stored);
  };

  return (
    <Screen>
      <Title sub="Asked before the app closes a process or opens an app on a laptop.">
        Choose a PIN
      </Title>
      <Field label="PIN (4 to 8 digits)" value={first} onChangeText={(t) => setFirst(digits(t))} keyboardType="number-pad" secureTextEntry maxLength={8} />
      <Field label="The same PIN again" value={second} onChangeText={(t) => setSecond(digits(t))} keyboardType="number-pad" secureTextEntry maxLength={8} />
      {problem ? <Banner text={problem} tone="danger" /> : null}
      <Button label="Save PIN" onPress={save} disabled={first.length < 4 || second.length < 4} />
    </Screen>
  );
}
