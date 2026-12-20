import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Platform } from 'react-native';

import type { UploadFile } from '@/lib/api/types';

import { stopSpeaking } from './speech';

/** Questions longer than this are cut off and sent, like a voice note. */
export const MAX_RECORDING_MS = 60_000;
/** Shorter than this is almost always an accidental tap. */
const MIN_RECORDING_MS = 700;
/** How many bars the live waveform shows. */
export const WAVE_BARS = 32;

export type RecordingResult =
  | { kind: 'audio'; file: UploadFile; durationMs: number }
  | { kind: 'too_short' }
  | { kind: 'cancelled' }
  | { kind: 'no_permission' }
  | { kind: 'failed' };

/** Metering is in decibels (-160 silent … 0 loudest). Turn it into 0–1 for the bars. */
function level(metering: number | undefined): number {
  if (metering === undefined) return 0.15;
  return Math.min(1, Math.max(0.06, (metering + 55) / 50));
}

/**
 * Hold-to-talk recording: `start()` on press, `finish()` on release (or
 * `finish(true)` to throw it away). Records AAC in an .m4a file, small enough
 * to upload quickly over the tailnet. Calls `onResult` once per recording.
 */
export function useVoiceRecorder(onResult: (result: RecordingResult) => void) {
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true });
  const state = useAudioRecorderState(recorder, 80);
  const [recording, setRecording] = useState(false);
  const [levels, setLevels] = useState<number[]>([]);
  // "Released before the mic was ready" and "already finishing" guards.
  const phase = useRef<'idle' | 'starting' | 'recording' | 'stopping'>('idle');
  const releasedEarly = useRef<{ cancel: boolean } | null>(null);

  const report = useEffectEvent(onResult);

  const finish = async (cancel = false) => {
    if (phase.current === 'starting') {
      releasedEarly.current = { cancel };
      return;
    }
    if (phase.current !== 'recording') return;
    phase.current = 'stopping';
    const durationMs = recorder.getStatus().durationMillis;
    try {
      await recorder.stop();
    } catch {
      // Already stopped; the file (if any) is still there.
    }
    setRecording(false);
    setLevels([]);
    phase.current = 'idle';
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});

    if (cancel) return report({ kind: 'cancelled' });
    if (durationMs < MIN_RECORDING_MS) return report({ kind: 'too_short' });
    const uri = recorder.uri;
    if (!uri) return report({ kind: 'failed' });
    const web = Platform.OS === 'web';
    report({
      kind: 'audio',
      durationMs,
      file: {
        uri,
        name: web ? 'question.webm' : 'question.m4a',
        type: web ? 'audio/webm' : 'audio/m4a',
      },
    });
  };

  const start = async () => {
    if (phase.current !== 'idle') return;
    phase.current = 'starting';
    releasedEarly.current = null;
    try {
      // A blocked mic can throw (on the web) instead of answering "not granted".
      const granted = await requestRecordingPermissionsAsync().then(
        (permission) => permission.granted,
        () => false,
      );
      if (!granted) {
        phase.current = 'idle';
        return report({ kind: 'no_permission' });
      }
      stopSpeaking();
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      phase.current = 'recording';
      setRecording(true);
    } catch (error) {
      // Developers see why in the console; the user only sees a friendly toast.
      if (__DEV__) console.warn('Recording failed to start', error);
      phase.current = 'idle';
      return report({ kind: 'failed' });
    }
    // The finger came up while the mic was still getting ready.
    // (Read through a cast: TypeScript can't see that the release handler set it meanwhile.)
    const early = releasedEarly.current as { cancel: boolean } | null;
    if (early) void finish(early.cancel);
  };

  const onTick = useEffectEvent((metering: number | undefined, durationMs: number) => {
    if (!recording) return;
    setLevels((current) => [...current, level(metering)].slice(-WAVE_BARS));
    if (durationMs >= MAX_RECORDING_MS) void finish();
  });

  useEffect(() => {
    onTick(state.metering, state.durationMillis);
  }, [state.metering, state.durationMillis]);

  return { recording, durationMs: recording ? state.durationMillis : 0, levels, start, finish };
}
