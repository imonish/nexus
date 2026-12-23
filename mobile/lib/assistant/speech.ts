import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import * as Speech from 'expo-speech';
import { create } from 'zustand';

import { hubFile } from '@/lib/hub/files';
import { readPreference, writePreference } from '@/lib/preferences';

const AUTO_SPEAK_KEY = 'nexus.speakReplies';

/** Settings → "Read voice answers aloud" (on unless turned off). */
export const useAutoSpeak = create<{ on: boolean; set: (on: boolean) => void }>()((set) => ({
  on: readPreference(AUTO_SPEAK_KEY) !== 'off',
  set: (on) => {
    writePreference(AUTO_SPEAK_KEY, on ? 'on' : 'off');
    set({ on });
  },
}));

/** Which reply is being read aloud right now (for the play / stop buttons). */
export const useSpeaking = create<{ id: string | null }>()(() => ({ id: null }));

let player: AudioPlayer | null = null;
let playerSubscription: { remove: () => void } | null = null;

export function stopSpeaking(): void {
  playerSubscription?.remove();
  playerSubscription = null;
  player?.remove();
  player = null;
  void Speech.stop();
  useSpeaking.setState({ id: null });
}

/**
 * Reads a reply aloud: the hub's own audio file when it sends one (played
 * with the pairing token, since the hub protects it), otherwise the phone's
 * built-in text-to-speech voice.
 */
export async function speakMessage(message: {
  id: string;
  text: string;
  audioUrl?: string;
}): Promise<void> {
  stopSpeaking();
  useSpeaking.setState({ id: message.id });
  await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false }).catch(() => {});

  if (message.audioUrl) {
    try {
      // The hub gives a spoken answer only to the device that asked for it.
      player = createAudioPlayer(await hubFile(message.audioUrl));
      playerSubscription = player.addListener('playbackStatusUpdate', (status) => {
        if (status.didJustFinish) stopSpeaking();
      });
      player.play();
      return;
    } catch {
      // Fall through to the phone's own voice.
    }
  }

  Speech.speak(message.text, {
    onDone: () => useSpeaking.setState({ id: null }),
    onStopped: () => useSpeaking.setState({ id: null }),
    onError: () => useSpeaking.setState({ id: null }),
  });
}
