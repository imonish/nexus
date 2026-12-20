import { create } from 'zustand';

import { toUserMessage } from '@/lib/api/errors';
import type { ActionResult, AssistantReply, ToolCall, UploadFile } from '@/lib/api/types';
import type { ApiClient } from '@/lib/api/client';

import { useSession } from '@/lib/store/session';

import { speakMessage, useAutoSpeak } from './speech';

/** Where an action the assistant proposed has got to. */
export type ProposalState = 'waiting' | 'confirming' | 'running' | 'done' | 'failed' | 'cancelled';

export type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  toolCalls?: ToolCall[];
  isError?: boolean;
  /** A user voice message: its length, and whether the hub is still transcribing it. */
  voice?: { durationMs: number; transcribing: boolean };
  /** Spoken version of an assistant reply, if the hub made one. */
  audioUrl?: string;
  /** An action the assistant wants to run, shown with inline Confirm / Cancel. */
  proposal?: { action: ActionResult; state: ProposalState; note?: string };
};

type ChatState = {
  messages: ChatMessage[];
  /** The hub is working on an answer. */
  thinking: boolean;
};

let counter = 0;
const nextId = () => `m${Date.now().toString(36)}${(counter += 1)}`;

/**
 * The conversation. It lives in memory only (never saved to disk), and outside
 * the screen so it survives switching tabs.
 */
export const useChat = create<ChatState>()(() => ({ messages: [], thinking: false }));

export function updateMessage(id: string, patch: Partial<ChatMessage>): void {
  useChat.setState((state) => ({
    messages: state.messages.map((message) =>
      message.id === id ? { ...message, ...patch } : message,
    ),
  }));
}

export function updateProposal(id: string, patch: Partial<NonNullable<ChatMessage['proposal']>>) {
  useChat.setState((state) => ({
    messages: state.messages.map((message) =>
      message.id === id && message.proposal
        ? { ...message, proposal: { ...message.proposal, ...patch } }
        : message,
    ),
  }));
}

export function clearChat(): void {
  useChat.setState({ messages: [], thinking: false });
}

function append(message: Omit<ChatMessage, 'id'>): string {
  const id = nextId();
  useChat.setState((state) => ({ messages: [...state.messages, { ...message, id }] }));
  return id;
}

function appendReply(reply: AssistantReply, speak: boolean): void {
  const pending = reply.pending_action;
  const id = append({
    role: 'assistant',
    text: reply.reply,
    toolCalls: reply.tool_calls,
    audioUrl: reply.audio_url,
    proposal:
      pending && pending.status === 'needs_confirmation'
        ? { action: pending, state: 'waiting' }
        : undefined,
  });
  if (speak) void speakMessage({ id, text: reply.reply, audioUrl: reply.audio_url });
}

function appendError(error: unknown): void {
  append({ role: 'assistant', text: toUserMessage(error), isError: true });
}

/** Sends a typed question. Typed questions get a written answer only. */
export async function sendText(api: ApiClient, text: string): Promise<void> {
  const trimmed = text.trim();
  if (!trimmed || useChat.getState().thinking) return;
  append({ role: 'user', text: trimmed });
  useChat.setState({ thinking: true });
  try {
    appendReply(await api.sendMessage(trimmed), false);
  } catch (error) {
    appendError(error);
  } finally {
    useChat.setState({ thinking: false });
  }
}

/**
 * Sends a recorded question. The bubble shows "Transcribing…" until the hub
 * answers with what it heard; spoken questions get a spoken answer.
 */
export async function sendVoice(api: ApiClient, file: UploadFile, durationMs: number) {
  if (useChat.getState().thinking) return;
  const id = append({ role: 'user', text: '', voice: { durationMs, transcribing: true } });
  useChat.setState({ thinking: true });
  try {
    const reply = await api.sendVoice(file);
    updateMessage(id, {
      text: reply.transcript ?? 'Voice message',
      voice: { durationMs, transcribing: false },
    });
    appendReply(reply, useAutoSpeak.getState().on);
  } catch (error) {
    updateMessage(id, { text: 'Voice message', voice: { durationMs, transcribing: false } });
    appendError(error);
  } finally {
    useChat.setState({ thinking: false });
  }
}

// Privacy: forget the conversation when the phone is unpaired or leaves demo mode.
useSession.subscribe((state, previous) => {
  const wasIn = previous.paired || previous.demoMode;
  const isIn = state.paired || state.demoMode;
  if (wasIn && !isIn) clearChat();
});
