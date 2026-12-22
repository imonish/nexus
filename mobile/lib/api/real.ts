import { toAuditPage } from '@/lib/hub/activity';
import { HubClient, HubError } from '@/lib/hub/client';
import {
  isSupportedAction,
  toActionResult,
  toApps,
  toAssistantReply,
  toDevices,
  toHubAction,
  toLocation,
  toProcess,
  unsupportedMessage,
} from '@/lib/hub/adapter';
import { subscribeToHub } from '@/lib/hub/live';

import type { ApiClient } from './client';
import { ApiError } from './errors';
import { createMockClient } from './mock';

type RealClientOptions = {
  hubUrl: string | null;
  deviceId: string | null;
  getToken: () => Promise<string | null>;
};

const NOT_PAIRED = 'This phone is not paired with a hub yet.';

/** "http://legion.ts.net:8000/" -> "http://legion.ts.net:8000". */
export function normalizeHubUrl(input: string): string {
  return input.trim().replace(/\/+$/, '');
}

/** The hub's errors (HubError) become the screens' errors (ApiError), with a readable message. */
export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof HubError) {
    if (error.status === 0) return new ApiError('network', error.message);
    if (error.status === 401) {
      return new ApiError(
        'unauthorized',
        'The hub no longer accepts this phone. Pair it again with a new token.',
        401,
      );
    }
    if (error.status === 503) {
      return new ApiError('device_offline', 'That device is offline right now.', 503);
    }
    return new ApiError(`http_${error.status}`, error.message, error.status);
  }
  return new ApiError('unknown', 'Something went wrong. Please try again.');
}

async function call<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw toApiError(error);
  }
}

/** Like call(), but 503 here means "voice is off on the hub", not "that device is offline". */
async function callAssistant<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof HubError && error.status === 503) {
      throw new ApiError('voice_unavailable', error.message, 503);
    }
    throw toApiError(error);
  }
}

/** A recording's bytes. Expo's fetch reads file:// (phone) and blob: (browser) addresses. */
async function readFile(uri: string): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await (await fetch(uri)).arrayBuffer());
}

/**
 * The real Nexus hub. Today the hub does devices, the task manager, actions (close app, open
 * app, ring, scenes), phone reports, the assistant and the activity log; those go to it. Basket,
 * notes, routines and reports come in later sprint days, so until then they answer from the demo
 * hub (lib/api/mock.ts), and those screens say so (see `isLiveFeature`).
 */
export function createRealClient({ hubUrl, deviceId, getToken }: RealClientOptions): ApiClient {
  const demo = createMockClient();

  async function hub(): Promise<HubClient> {
    const token = await getToken();
    if (!hubUrl || !deviceId || !token) throw new ApiError('not_paired', NOT_PAIRED, 401);
    return new HubClient({ hubUrl: normalizeHubUrl(hubUrl), deviceId, token });
  }

  async function summary(id: string) {
    const devices = await (await hub()).devices();
    const found = devices.find((device) => device.device_id === id);
    if (!found) throw new ApiError('not_found', 'The hub does not know this device any more.', 404);
    return found;
  }

  return {
    mode: 'real',

    health: () =>
      call(async () => {
        if (!hubUrl) throw new ApiError('not_paired', NOT_PAIRED);
        const answer = await new HubClient({
          hubUrl: normalizeHubUrl(hubUrl),
          deviceId: '',
          token: '',
        }).health();
        return { status: answer.status, version: answer.version };
      }),
    pair: () =>
      Promise.reject(
        new ApiError('not_supported', 'Pair with a token from pair_device.py on the hub laptop.'),
      ),

    getDevices: () => call(async () => toDevices(await (await hub()).devices())),
    getProcesses: (id) =>
      call(async () => (await (await hub()).processes(id)).processes.map(toProcess)),
    getApps: (id) => call(async () => toApps(await summary(id))),
    getScenes: () =>
      call(async () => {
        const scenes = await (await hub()).scenes();
        return scenes.map(({ scene, steps }) => ({ id: scene, steps }));
      }),
    createAction: (id, body) =>
      call(async () => {
        const request = toHubAction(body);
        if (!request || !isSupportedAction(body)) {
          throw new ApiError('not_supported', unsupportedMessage(body), 400);
        }
        return toActionResult(await (await hub()).requestAction(id, request));
      }),
    confirmAction: (actionId) =>
      call(async () => toActionResult(await (await hub()).confirm(actionId))),
    cancelAction: (actionId) =>
      call(async () => toActionResult(await (await hub()).cancel(actionId))),
    getLocation: (id) =>
      call(async () => {
        const location = toLocation(await summary(id));
        if (!location)
          throw new ApiError('no_location', 'This phone has not shared a place yet.', 404);
        return location;
      }),
    // The phone agent reports over /ws/agent (lib/agent/phoneAgent.ts), not through here.
    postPhoneStatus: () => Promise.resolve(),

    sendMessage: (text) =>
      callAssistant(async () => toAssistantReply(await (await hub()).ask(text))),
    sendVoice: (audio) =>
      callAssistant(async () => {
        const recording = { bytes: await readFile(audio.uri), type: audio.type };
        return toAssistantReply(await (await hub()).askAloud(recording));
      }),
    getBasket: (query) => demo.getBasket(query),
    addBasketImage: (input) => demo.addBasketImage(input),
    addBasketNote: (text) => demo.addBasketNote(text),
    updateBasketItem: (id, patch) => demo.updateBasketItem(id, patch),
    searchNotes: (query) => demo.searchNotes(query),
    getRoutines: () => demo.getRoutines(),
    createRoutine: (input) => demo.createRoutine(input),
    updateRoutine: (id, input) => demo.updateRoutine(id, input),
    deleteRoutine: (id) => demo.deleteRoutine(id),
    getCheckins: (date) => demo.getCheckins(date),
    answerCheckin: (id, answer) => demo.answerCheckin(id, answer),
    getDailyReport: (date) => demo.getDailyReport(date),
    getWeeklyReport: (weekStart) => demo.getWeeklyReport(weekStart),
    getAuditLog: ({ limit = 50, cursor } = {}) =>
      call(async () => {
        const before = cursor ? Number(cursor) : undefined;
        return toAuditPage(await (await hub()).actions(limit, before), limit, deviceId);
      }),

    subscribe: (handlers) => {
      let unsubscribe: (() => void) | null = null;
      let stopped = false;
      void hub().then(
        (client) => {
          if (!stopped) unsubscribe = subscribeToHub(client, handlers);
        },
        () => handlers.onStatus('reconnecting'),
      );
      return () => {
        stopped = true;
        unsubscribe?.();
      };
    },
  };
}
