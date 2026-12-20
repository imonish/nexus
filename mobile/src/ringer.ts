// NX-603: make the phone ring loudly, to find it.
//
// Plays assets/ring.wav (our own alarm tone) in a loop at full player volume and vibrates,
// until the time is up or someone taps Stop. Android plays it on the media stream, so a phone
// with media volume at zero stays quiet; the vibration still works.

import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { Vibration } from 'react-native';

const PATTERN = [0, 700, 300]; // wait, vibrate, pause (ms), repeated

let player: AudioPlayer | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let onStop: (() => void) | null = null;

/** Start ringing for `seconds`. Calls `stopped` when it ends, either way. */
export async function startRinging(seconds: number, stopped: () => void): Promise<void> {
  stopRinging();
  onStop = stopped;
  await setAudioModeAsync({
    playsInSilentMode: true, // ring even in silent mode (where the system allows it)
    shouldPlayInBackground: true,
    interruptionMode: 'doNotMix', // pause music while it rings
  });
  player = createAudioPlayer(require('../assets/ring.wav'));
  player.loop = true;
  player.volume = 1;
  player.play();
  Vibration.vibrate(PATTERN, true);
  timer = setTimeout(stopRinging, seconds * 1000);
}

export function stopRinging(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  Vibration.cancel();
  if (player) {
    player.pause();
    player.remove();
    player = null;
  }
  const done = onStop;
  onStop = null;
  done?.();
}
