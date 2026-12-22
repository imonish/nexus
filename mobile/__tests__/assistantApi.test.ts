import { createRealClient } from '@/lib/api/real';
import { isLiveFeature } from '@/lib/api/client';
import { toAssistantReply } from '@/lib/hub/adapter';
import type { AssistantReply } from '@/lib/hub/types';

// The real client also makes the demo hub, whose timers would outlive the test.
jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });

const pending = {
  action_id: 'a1',
  device_id: 'legion',
  action: 'kill_process',
  summary: 'Close Spotify.exe (PID 5) on legion',
  state: 'needs_confirmation' as const,
  message: 'Confirm within 60 s to run it',
  expires_at: null,
};
const answer: AssistantReply = {
  reply: 'Please confirm.',
  tool_calls: [{ tool: 'close_app', args: { app: 'spotify' }, result_summary: 'Not closed yet.' }],
  pending_action: pending,
  transcript: 'Close Spotify',
  audio_url: '/assistant/audio/x1',
  timings_ms: { brain: 300 },
};

const client = () =>
  createRealClient({
    hubUrl: 'http://legion:8000/',
    deviceId: 'phone',
    getToken: async () => 'secret-token',
  });

describe('the assistant on the real hub', () => {
  const original = globalThis.fetch;
  const fetcher = jest.fn();
  beforeEach(() => {
    fetcher.mockReset();
    globalThis.fetch = fetcher as unknown as typeof fetch;
  });
  afterAll(() => {
    globalThis.fetch = original;
  });

  it('sends a typed question and shows what waits for the PIN', async () => {
    fetcher.mockResolvedValue(new Response(JSON.stringify(answer)));
    const reply = await client().sendMessage('close spotify');

    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe('http://legion:8000/assistant/message');
    expect(JSON.parse(init.body)).toEqual({ text: 'close spotify' });
    expect(reply.pending_action).toEqual({
      action_id: 'a1',
      status: 'needs_confirmation',
      message: 'Close Spotify.exe (PID 5) on legion?',
    });
  });

  it('confirms the proposal on the hub, not in the demo', async () => {
    fetcher.mockResolvedValue(new Response(JSON.stringify({ ...pending, state: 'done' })));
    expect((await client().confirmAction('a1')).status).toBe('done');
    expect(fetcher.mock.calls[0][0]).toBe('http://legion:8000/actions/a1/confirm');
  });

  it('sends a recording as the sound file itself, signed', async () => {
    const sound = new Uint8Array([1, 2, 3]);
    fetcher
      .mockResolvedValueOnce(new Response(sound))
      .mockResolvedValueOnce(new Response(JSON.stringify(answer)));
    const file = { uri: 'file:///cache/question.m4a', name: 'question.m4a', type: 'audio/m4a' };
    const reply = await client().sendVoice(file);

    expect(fetcher.mock.calls[0][0]).toBe(file.uri);
    const [url, init] = fetcher.mock.calls[1];
    expect(url).toBe('http://legion:8000/assistant/voice');
    expect(Array.from(init.body)).toEqual([1, 2, 3]);
    expect(init.headers).toMatchObject({
      'Content-Type': 'audio/m4a',
      'X-Nexus-Device': 'phone',
      Authorization: 'Bearer secret-token',
    });
    expect(reply).toMatchObject({ transcript: 'Close Spotify', audio_url: '/assistant/audio/x1' });
  });

  it('shows the reason the hub gives, not "device offline"', async () => {
    const detail = 'Voice is not installed on the hub (requirements-ai.txt)';
    fetcher.mockImplementation(async (url: string) =>
      url.startsWith('file:')
        ? new Response('x')
        : new Response(JSON.stringify({ detail }), { status: 503 }),
    );
    const file = { uri: 'file:///q.m4a', name: 'q.m4a', type: 'audio/m4a' };
    await expect(client().sendVoice(file)).rejects.toMatchObject({ message: detail });
  });

  it('leaves out what the hub did not send', () => {
    const plain = { ...answer, pending_action: null, transcript: null, audio_url: null };
    expect(toAssistantReply(plain)).toEqual({
      reply: 'Please confirm.',
      tool_calls: answer.tool_calls,
    });
  });

  it('is live, so its screen carries no demo label', () => {
    expect(isLiveFeature('real', 'assistant')).toBe(true);
    expect(isLiveFeature('real', 'activity')).toBe(true);
    expect(isLiveFeature('real', 'reports')).toBe(false);
  });
});
