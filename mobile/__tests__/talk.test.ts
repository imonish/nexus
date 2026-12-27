import type { ApiClient } from '@/lib/api/client';
import { clearChat, useChat } from '@/lib/assistant/chat';
import { askByVoice, closeTalk, startListening, useTalk } from '@/lib/assistant/talk';

jest.mock('@/lib/assistant/speech', () => ({
  speakMessage: jest.fn(),
  useAutoSpeak: { getState: () => ({ on: false }) },
}));
jest.mock('@/lib/store/session', () => ({ useSession: { subscribe: jest.fn() } }));

const file = { uri: 'file:///q.m4a', name: 'question.m4a', type: 'audio/m4a' };
const answering = (sendVoice: () => Promise<unknown>) => ({ sendVoice }) as unknown as ApiClient;
const reply = { transcript: 'Is my laptop charging?', reply: 'Yes, at 82%.', tool_calls: [] };

describe('asking from the tab bar', () => {
  beforeEach(() => {
    clearChat();
    closeTalk();
  });

  it('shows the same answer that the chat keeps', async () => {
    startListening();
    expect(useTalk.getState().phase).toBe('listening');
    await askByVoice(
      answering(() => Promise.resolve(reply)),
      file,
      1_500,
    );
    const { phase, answerId } = useTalk.getState();
    const last = useChat.getState().messages.at(-1);
    expect(phase).toBe('answer');
    expect(last).toMatchObject({ id: answerId, role: 'assistant', text: 'Yes, at 82%.' });
  });

  it('says what went wrong when the hub cannot be reached', async () => {
    await askByVoice(
      answering(() => Promise.reject(new Error('offline'))),
      file,
      1_500,
    );
    const last = useChat.getState().messages.at(-1);
    expect(useTalk.getState()).toMatchObject({ phase: 'answer', answerId: last?.id });
    expect(last?.isError).toBe(true);
  });

  it('does not pop up an answer after it was closed', async () => {
    const asked = askByVoice(
      answering(() => Promise.resolve(reply)),
      file,
      1_500,
    );
    closeTalk();
    await asked;
    expect(useTalk.getState().phase).toBe('idle');
    expect(useChat.getState().messages).toHaveLength(2); // it is still in the chat
  });
});
