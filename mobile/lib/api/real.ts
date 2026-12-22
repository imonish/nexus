import { addDays, fromISODate, startOfDay, startOfWeek } from '@/lib/dates';
import { toAuditPage } from '@/lib/hub/activity';
import { HubClient, HubError } from '@/lib/hub/client';
import {
  isSupportedAction,
  toActionResult,
  toApps,
  toAssistantReply,
  toBasketItem,
  toCheckIn,
  toDevices,
  toHubAction,
  toLocation,
  toProcess,
  toRoutineInput,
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

/** A recording's or photo's bytes. Expo's fetch reads file:// (phone) and blob: (browser) addresses. */
async function readFile(uri: string): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await (await fetch(uri)).arrayBuffer());
}

/**
 * The real Nexus hub. Today the hub does devices, the task manager, actions (close app, open
 * app, ring, scenes), phone reports, the assistant, the activity log, the basket and notes,
 * routines, check-ins and places; those go to it. Reports come on Day 14, so until then they answer
 * from the demo hub (lib/api/mock.ts), and those screens say so (see `isLiveFeature`).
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
    getBasket: ({ date, range }) =>
      call(async () => {
        // Only the phone knows its time zone, so it says when its day starts and ends.
        const day = fromISODate(date);
        const start = range === 'day' ? startOfDay(day) : startOfWeek(day);
        const end = addDays(start, range === 'day' ? 1 : 7);
        return (await (await hub()).basket(start, end)).map(toBasketItem);
      }),
    addBasketImage: ({ kind, image }) =>
      call(async () => {
        const photo = { bytes: await readFile(image.uri), type: image.type };
        return toBasketItem(await (await hub()).addPhoto(kind, photo));
      }),
    addBasketNote: (text) => call(async () => toBasketItem(await (await hub()).addNote(text))),
    addVoiceNote: (audio) =>
      callAssistant(async () => {
        const recording = { bytes: await readFile(audio.uri), type: audio.type };
        return toBasketItem(await (await hub()).addVoiceNote(recording));
      }),
    updateBasketItem: (id, patch) =>
      call(async () => toBasketItem(await (await hub()).changeItem(id, patch))),
    searchNotes: (query) =>
      call(async () => {
        const hits = await (await hub()).searchNotes(query.trim());
        return hits.map(({ item, score }) => ({ item: toBasketItem(item), score }));
      }),
    getRoutines: () => call(async () => (await hub()).routines()),
    createRoutine: (input) => call(async () => (await hub()).addRoutine(toRoutineInput(input))),
    updateRoutine: (id, input) =>
      call(async () => (await hub()).changeRoutine(id, toRoutineInput(input))),
    deleteRoutine: (id) => call(async () => (await hub()).deleteRoutine(id)),
    getCheckins: (date) => call(async () => (await (await hub()).checkins(date)).map(toCheckIn)),
    answerCheckin: (id, answer) =>
      call(async () => toCheckIn(await (await hub()).answerCheckin(id, answer))),
    getPlaceEvents: (date) =>
      call(async () => {
        const start = startOfDay(fromISODate(date));
        return (await hub()).placeEvents(start, addDays(start, 1));
      }),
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
