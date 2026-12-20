import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { Vibration } from 'react-native';
import { create } from 'zustand';

/** Stop on its own after a minute unless the hub asks for another length (5-120 s). */
const DEFAULT_RING_SECONDS = 60;
/** Vibrate 0.8 s, pause 0.6 s, repeat. */
const VIBRATION_PATTERN = [0, 800, 600];

type RingState = { ringing: boolean };

/** Whether this phone is ringing right now. The alarm screen reads it. */
export const useRinging = create<RingState>()(() => ({ ringing: false }));

let player: AudioPlayer | null = null;
let stopTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Plays a loud, looping chime and vibrates, even when the phone is on silent.
 * Kept outside React on purpose: the sound must keep going while screens
 * change underneath the alarm.
 */
export function startRinging(seconds: number = DEFAULT_RING_SECONDS): void {
  if (useRinging.getState().ringing) return;
  useRinging.setState({ ringing: true });

  setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'doNotMix' }).catch(() => {});
  try {
    player ??= createAudioPlayer(require('../../assets/sounds/ring.wav'));
    player.loop = true;
    player.volume = 1;
    void player.seekTo(0);
    player.play();
  } catch {
    // No sound (e.g. the browser blocked it): the vibration and the screen still show.
  }
  Vibration.vibrate(VIBRATION_PATTERN, true);
  stopTimer = setTimeout(stopRinging, seconds * 1_000);
}

export function stopRinging(): void {
  if (stopTimer) clearTimeout(stopTimer);
  stopTimer = null;
  player?.pause();
  Vibration.cancel();
  useRinging.setState({ ringing: false });
}
