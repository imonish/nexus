// The sheet shown before any control action: what will happen, and the PIN (NX-504).
// For a risky action the hub has already answered "needs confirmation" (NX-403); this sheet
// is where the owner gives that confirmation.

import { useEffect, useRef, useState } from 'react';
import { Modal, Text, View } from 'react-native';

import { pinMatches, PinGuard } from './pin';
import type { StoredPin } from './storage';
import { Button, colors, Field, styles } from './ui';

export interface ConfirmRequest {
  title: string; // "Close chrome.exe?"
  summary: string; // "Close chrome.exe (PID 20) on yoga"
  warning?: string; // "Unsaved work in it will be lost."
  confirmLabel: string;
  danger?: boolean;
}

const guard = new PinGuard(); // one for the whole app, so closing the sheet does not reset it

export function ConfirmSheet({
  request,
  pin,
  onConfirm,
  onCancel,
}: {
  request: ConfirmRequest | null;
  pin: StoredPin;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
}) {
  const [entered, setEntered] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [, tick] = useState(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    setEntered('');
    setProblem(null);
    setBusy(false);
  }, [request]);

  // While locked, redraw every second so the countdown moves.
  useEffect(() => {
    timer.current = setInterval(() => guard.waitMs() > 0 && tick((n) => n + 1), 1000);
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, []);

  const waitS = Math.ceil(guard.waitMs() / 1000);

  const submit = async () => {
    if (guard.waitMs() > 0) return;
    const correct = await pinMatches(entered, pin);
    guard.record(correct);
    if (!correct) {
      setEntered('');
      setProblem(
        guard.waitMs() > 0
          ? 'Too many wrong PINs. Wait 30 s.'
          : `Wrong PIN. ${guard.triesLeft} tries left.`,
      );
      return;
    }
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={request !== null} transparent animationType="slide" onRequestClose={onCancel}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: '#000A' }}>
        <View style={[styles.card, { margin: 0, borderRadius: 20, padding: 20, gap: 8 }]}>
          <Text style={[styles.title, { fontSize: 20 }]}>{request?.title}</Text>
          <Text style={styles.text}>{request?.summary}</Text>
          {request?.warning ? (
            <Text style={[styles.text, { color: colors.warning }]}>{request.warning}</Text>
          ) : null}
          <View style={{ height: 8 }} />
          <Field
            label="Your PIN"
            value={entered}
            onChangeText={(text) => setEntered(text.replace(/\D/g, '').slice(0, 8))}
            keyboardType="number-pad"
            secureTextEntry
            autoFocus
            maxLength={8}
            onSubmitEditing={submit}
            editable={waitS === 0 && !busy}
          />
          {waitS > 0 ? (
            <Text style={[styles.text, { color: colors.danger }]}>Locked. Try again in {waitS} s.</Text>
          ) : problem ? (
            <Text style={[styles.text, { color: colors.danger }]}>{problem}</Text>
          ) : null}
          <View style={[styles.row, { marginTop: 8 }]}>
            <Button label="Cancel" kind="plain" onPress={onCancel} disabled={busy} style={{ flex: 1 }} />
            <Button
              label={request?.confirmLabel ?? 'Confirm'}
              kind={request?.danger ? 'danger' : 'primary'}
              onPress={submit}
              busy={busy}
              disabled={entered.length < 4 || waitS > 0}
              style={{ flex: 1 }}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}
