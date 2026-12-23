import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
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
/** How often the waveform and the timer update while recording. */
const TICK_MS = 80;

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
export function useVoiceRecorder(
  onResult: (result: RecordingResult) => void,
  maxMs = MAX_RECORDING_MS,
) {
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true });
  const [recording, setRecording] = useState(false);
  const [durationMs, setDurationMs] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  // "Released before the mic was ready" and "already finishing" guards.
  const phase = useRef<'idle' | 'starting' | 'recording' | 'stopping'>('idle');
  const releasedEarly = useRef<{ cancel: boolean } | null>(null);

  // The newest callback, for start() and finish(): they run from touches, after awaits.
  const onResultRef = useRef(onResult);
  useEffect(() => {
    onResultRef.current = onResult;
  }, [onResult]);
  const report = (result: RecordingResult) => onResultRef.current(result);

  const finish = async (cancel = false) => {
    if (phase.current === 'starting') {
      releasedEarly.current = { cancel };
      return;
    }
    if (phase.current !== 'recording') return;
    phase.current = 'stopping';
    const recordedMs = recorder.getStatus().durationMillis;
    try {
      await recorder.stop();
    } catch {
      // Already stopped; the file (if any) is still there.
    }
    setRecording(false);
    setDurationMs(0);
    setLevels([]);
    phase.current = 'idle';
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});

    if (cancel) return report({ kind: 'cancelled' });
    if (recordedMs < MIN_RECORDING_MS) return report({ kind: 'too_short' });
    const uri = recorder.uri;
    if (!uri) return report({ kind: 'failed' });
    const web = Platform.OS === 'web';
    report({
      kind: 'audio',
      durationMs: recordedMs,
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

  const onTick = useEffectEvent(() => {
    if (phase.current !== 'recording') return;
    const status = recorder.getStatus();
    setDurationMs(status.durationMillis);
    setLevels((current) => [...current, level(status.metering)].slice(-WAVE_BARS));
    if (status.durationMillis >= maxMs) void finish();
  });

  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => onTick(), TICK_MS);
    return () => clearInterval(timer);
  }, [recording]);

  // The screen closed in the middle of a recording: it is thrown away with the recorder.
  useEffect(
    () => () => {
      if (phase.current === 'idle') return;
      phase.current = 'idle';
      void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    },
    [],
  );

  return { recording, durationMs, levels, start, finish };
}
