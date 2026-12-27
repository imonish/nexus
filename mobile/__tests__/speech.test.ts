import { createAudioPlayer } from 'expo-audio';
import * as Speech from 'expo-speech';

import { speakMessage, useSpeaking } from '@/lib/assistant/speech';

type Status = { didJustFinish: boolean; error: string | null };

jest.mock('expo-speech', () => ({ speak: jest.fn(), stop: jest.fn() }));
jest.mock('expo-audio', () => ({
  setAudioModeAsync: jest.fn(async () => {}),
  createAudioPlayer: jest.fn(),
}));
jest.mock('@/lib/hub/files', () => ({ hubFile: jest.fn(async (uri: string) => ({ uri })) }));
jest.mock('@/lib/preferences', () => ({ readPreference: () => null, writePreference: () => {} }));

const message = { id: 'm1', text: 'It is charging.', audioUrl: '/assistant/audio/a' };

async function start(): Promise<(status: Status) => void> {
  let report: (status: Status) => void = () => {};
  jest.mocked(createAudioPlayer).mockReturnValue({
    addListener: (_name: string, listener: (status: Status) => void) => {
      report = listener;
      return { remove: () => {} };
    },
    play: () => {},
    remove: () => {},
  } as unknown as ReturnType<typeof createAudioPlayer>);
  await speakMessage(message);
  return (status) => report(status);
}

describe('reading an answer aloud', () => {
  beforeEach(() => jest.clearAllMocks());

  it("plays the hub's file and is over when the file is", async () => {
    const report = await start();
    expect(useSpeaking.getState().id).toBe('m1');
    report({ didJustFinish: true, error: null });
    expect(useSpeaking.getState().id).toBeNull();
    expect(Speech.speak).not.toHaveBeenCalled();
  });

  it("uses the phone's own voice when the file does not load", async () => {
    const report = await start();
    report({ didJustFinish: false, error: 'HTTP 404' });
    expect(Speech.speak).toHaveBeenCalledWith('It is charging.', expect.anything());
    expect(useSpeaking.getState().id).toBe('m1');
    jest.mocked(Speech.speak).mock.calls[0][1]?.onDone?.();
    expect(useSpeaking.getState().id).toBeNull();
  });
});
