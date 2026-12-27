import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import * as Speech from 'expo-speech';
import { Platform } from 'react-native';
import { create } from 'zustand';

import { hubFile, type HubFile } from '@/lib/hub/files';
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
      const source = await playable(await hubFile(message.audioUrl));
      if (useSpeaking.getState().id !== message.id) return; // stopped while it loaded
      player = createAudioPlayer(source);
      playerSubscription = player.addListener('playbackStatusUpdate', (status) => {
        if (status.didJustFinish) stopSpeaking();
        else if (status.error) {
          // The file is gone or the hub is away: without this, it would say "Stop" forever.
          stopSpeaking();
          useSpeaking.setState({ id: message.id });
          speakWithPhone(message.text);
        }
      });
      player.play();
      return;
    } catch {
      // Fall through to the phone's own voice.
    }
  }

  speakWithPhone(message.text);
}

function speakWithPhone(text: string): void {
  const done = () => useSpeaking.setState({ id: null });
  Speech.speak(text, { onDone: done, onStopped: done, onError: done });
}

/** A browser can't send the token when it plays a sound, so there the file is fetched first. */
async function playable(file: HubFile): Promise<HubFile> {
  if (Platform.OS !== 'web' || !file.headers) return file;
  const answer = await fetch(file.uri, { headers: file.headers });
  if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
  return { uri: URL.createObjectURL(await answer.blob()) };
}
