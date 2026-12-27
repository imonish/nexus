import { create } from 'zustand';

import type { ApiClient } from '@/lib/api/client';
import type { UploadFile } from '@/lib/api/types';

import { sendVoice, useChat } from './chat';

/** What the mic in the tab bar is doing. Home shows it over the lion. */
export type TalkPhase = 'idle' | 'listening' | 'thinking' | 'answer';

type TalkState = {
  phase: TalkPhase;
  /** The microphone is really recording (it needs a moment after the press). */
  recording: boolean;
  /** Slid far enough left: letting go throws the recording away. */
  cancelArmed: boolean;
  /** Loudness of the voice, 0 to 1. */
  level: number;
  /** The chat message that holds the answer, so Home and the Assistant tab show the same one. */
  answerId: string | null;
};

const IDLE: TalkState = {
  phase: 'idle',
  recording: false,
  cancelArmed: false,
  level: 0,
  answerId: null,
};

export const useTalk = create<TalkState>()(() => IDLE);

export function startListening(): void {
  useTalk.setState({ ...IDLE, phase: 'listening' });
}

export function closeTalk(): void {
  useTalk.setState(IDLE);
}

/** Sends the recording through the normal chat, then points at the answer. */
export async function askByVoice(api: ApiClient, file: UploadFile, durationMs: number) {
  useTalk.setState({ ...IDLE, phase: 'thinking' });
  await sendVoice(api, file, durationMs);
  // The mic was pressed again, or the answer was closed, while the hub was thinking.
  if (useTalk.getState().phase !== 'thinking') return;
  const last = useChat.getState().messages.at(-1);
  if (last?.role === 'assistant') useTalk.setState({ phase: 'answer', answerId: last.id });
  else closeTalk();
}
