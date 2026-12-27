# Decision log

Short records of why we chose something. Newest at the bottom.
Format: context → decision → why → what we would try next.

---

## ADR-001: A 3B model as the always-loaded brain

**Date:** 2026-12-19 (Day 1, NX-103)
**Status:** Accepted

### Context

The brain turns commands like "how much battery does the Yoga have?" into tool calls and short
answers. It runs on the Legion's RTX 3060 laptop GPU, which has **6 GB of VRAM**. Later sprints
also need specialist models for speech (faster-whisper), meals (a small vision-language model)
and receipts (PaddleOCR).

### Decision

Use **`qwen2.5:3b`** (Ollama's default 4-bit quantised build) as the brain, kept loaded all the time.

### Why

1. **It fits, with room for small helpers.** The weights are about 1.9 GB, and it takes
   2.1 GB of VRAM when loaded (measured below). Specialist models load on demand and unload
   afterwards with Ollama's `keep_alive`.
2. **It is fast enough for commands.** Measured: 128 tokens/s, and a one-sentence answer in
   0.23 s once loaded. A 7B–8B model would fill almost the whole card and leave no room for
   speech or vision.
3. **It is good at structured output.** Qwen 2.5 handles instructions, JSON and tool calling well
   for its size, which is what a command router needs. It does not need to write essays.
4. **It is free and local.** No API keys, no data leaving the device.

### Trade-offs we accept

- Weaker reasoning than larger models: complex multi-step requests may need to be split up.
- Less general knowledge: Nexus answers from tools and notes (RAG), not from memory.
- The meal-photo model does not fit beside it (see below), so photos wait for the nightly batch.

### Measured on Day 1

On the Legion with Ollama 0.40.24 (details in [models.md](../guides/models.md)):

| What | Result |
|------|--------|
| VRAM | 2.0 GB in `ollama ps`, 2.1 GB in `nvidia-smi` (4,096-token context) |
| Speed | 128 tokens/s; 0.23 s for a one-sentence answer once loaded |
| Load time | 3.7 s (44 s the very first time after the download) |
| Next to the embeddings model or `moondream` | Both fit; the brain stays loaded |
| Next to `qwen2.5vl:3b` (4.0 GB) | Does not fit: Ollama unloads the brain, which takes 2.85 s to come back |

The earlier estimate of "about 3 GB free for a specialist" was too hopeful for vision: Windows
itself uses about 1 GB of the card, and `qwen2.5vl:3b` really takes 4.0 GB, not the 2.6 GB that
`ollama ps` reports. That is why meal photos belong in the nightly batch.

### What we would try next if it is not good enough

Measured on Day 10 with the evaluation set in `data/`:

1. **`qwen3:4b`**: newer and better at reasoning and tool use. Already downloaded as the backup
   brain: 3.1 GB of VRAM and 91 tokens/s, but it reasons before every answer (about 450 tokens,
   5.5 s, before a two-sentence reply). Good for hard questions, too slow for quick commands.
2. **`llama3.2:3b`**: same size class, different training; a good second opinion on tool calling.
3. Only if both fail: a better prompt and few-shot examples before reaching for a bigger model,
   because a bigger model breaks the 6 GB budget.

Switching is one line in `.env` (`BRAIN_MODEL=...`), so comparing models is cheap.

---

## ADR-002: Speech and OCR run on the CPU

**Date:** 2026-12-19 (Day 1, model setup)
**Status:** Accepted

### Context

The GPU has 6 GB of VRAM, and Windows already uses about 1 GB of it before any model loads.
The brain and the vision model can only run well on the GPU. Speech-to-text, text-to-speech
and OCR are smaller models that also have good CPU builds.

### Decision

- **faster-whisper `small`, int8, on the CPU** for speech to text.
- **Piper `en_US-lessac-medium` on the CPU** for text to speech.
- **PaddleOCR (PP-OCRv6 medium, the default in paddleocr 3.8.0) with the CPU build of
  PaddlePaddle** for receipts and screenshots.

### Why (measured on the Legion, warm models)

| Model | Task | Time |
|-------|------|------|
| Piper | Speak a 3.1 s sentence | 0.13–0.23 s (about 20× faster than real time) |
| faster-whisper small int8 | Transcribe that 3.1 s sentence | about 2.0 s (load once: 2.7 s) |
| PaddleOCR PP-OCRv6 medium | Read a small receipt image | about 3.1 s |

All three are fast enough for their jobs and use **zero VRAM**, so the GPU stays free for the
LLMs. Whisper understood the test sentence almost word for word.

### Trade-offs we accept

- About 2 s of speech recognition is added to every voice command.
- OCR runs with PaddlePaddle's oneDNN acceleration turned off (`enable_mkldnn=False`), because
  PaddlePaddle 3.3.1 crashed in that code path on the Legion. It is slower, but OCR runs in the
  nightly batch, where a few seconds per receipt does not matter.

### What we would try next

- Voice too slow: `base.en` instead of `small` (faster, a bit less accurate), or whisper on the
  GPU (needs NVIDIA's cuBLAS and cuDNN 9 libraries and about 1 GB of VRAM).
- OCR too slow: test an older PaddlePaddle (3.2.x) to see whether oneDNN works there, or
  switch to the much smaller PP-OCRv5 *mobile* models.

---

## ADR-003: Agents keep one WebSocket open to the hub

**Date:** 2026-12-20 (Day 2, NX-203, NX-204)
**Status:** Accepted

### Context

Each laptop must send its status to the hub every 5 seconds (NX-203) and keep trying when the
hub is offline (NX-204). From Day 4, the hub must also send commands to a laptop (close an app,
lock, shut down) the moment the owner taps a button.

### Decision

- The agent opens **one WebSocket** to the hub (`/ws/agent`) and keeps it open. It sends a
  `StatusReport` (JSON, about 1.4 KB) every 5 seconds, counted from the start of one reading
  to the start of the next. The hub will send commands back down the same connection.
- Reconnecting uses the **websockets library's own retry loop** (`async for ... in
  connect(...)`). We only choose the waits: a random part of 1 s first, then 1, 2, 4, 8, 16
  and at most 30 s. A successful connection starts the waits from the beginning again.
- If the hub refuses the token (HTTP 403), the agent **stops** with a clear message instead
  of retrying, because the same token will never work.

### Why

1. **Both directions on one connection.** The laptop calls the hub, so the laptop needs no
   open port of its own, and the hub can still push a command instantly. Plain HTTP would
   need polling ("any commands for me?") or a second connection.
2. **Cheap.** After the handshake, each report is one small message. HTTP would resend its
   headers and the token with every report.
3. **Less code to get wrong.** The library's retry loop is tested by its authors, and it knows
   which errors are worth retrying (network errors, HTTP 5xx) and which are not (403).
4. **Growing waits with a random start.** After a hub restart, the agents do not all knock in
   the same second, and a laptop whose hub is off for hours tries only twice a minute.

### Measured on the Legion

Real hub and agent, started with `run_hub.ps1` and `run_agent.ps1`:

| What | Result |
|------|--------|
| Time between reports | 4.96–5.00 s |
| Hub killed | The agent noticed at its next report, 3.4 s later |
| Hub down for 19 s | 4 tries, after waits of 0.6, 1, 2 and 4 s; the agent kept running |
| Hub back | The agent reported again 0.7 s later |
| Agent killed | The hub showed the laptop offline 0.2 s later |
| Agent cost | 8.4% of one core (0.53% of the 16-core CPU), 39 MB of RAM |

### Trade-offs we accept

- A crashed hub is noticed only at the next report (up to 5 s later).
- A network that vanishes without a goodbye (Wi-Fi off, laptop asleep) is noticed by the
  WebSocket ping, which takes up to about 40 s. Until then the hub still shows the laptop online.
- An offline laptop sends nothing, so there is no history of what happened while it was away.
  The hub keeps only the latest report, in memory, until the database arrives (Day 3).
- Reading ~265 processes every 5 s is most of the agent's cost: 0.44 s of CPU time per reading.

### What we would try next

- Send the process list less often, for example every 30 s, or only while the app is open.
- A shorter ping interval if the dashboard must notice a sleeping laptop sooner.

---

## ADR-004: Per-device pairing tokens made with HMAC

**Date:** 2026-12-20 (Day 2, NX-203)
**Status:** Superseded by ADR-005 on Day 3, once the database existed

### Context

The project rule is that every device proves who it is with a pairing token. Day 2 has no
database yet (that comes on Day 3), so the hub has nowhere to keep a list of tokens.

### Decision

- A device's token is an **HMAC-SHA256 of its name, keyed with `PAIRING_SECRET`**, for example
  `HMAC(secret, "nexus-device-token:v1:yoga")`. Only the hub knows the secret, and
  `scripts/devices/pair_device.py` prints the token for one device.
- The agent sends it in the **headers** of the WebSocket handshake:
  `Authorization: Bearer <token>` and `X-Nexus-Device: yoga`. Never in the URL.
- The hub makes the token again from the name and compares the two with
  `hmac.compare_digest`. A wrong token closes the connection before it opens (HTTP 403).
  `GET /devices` answers 401.
- While `PAIRING_SECRET` is shorter than 32 characters or still the example value, the hub
  refuses every device.

### Why

1. **One token per device.** A token copied from the Legion does not work for the Yoga
   (tested end to end: the hub answers 403 and the agent stops).
2. **Nothing stored, so nothing to steal from storage.** The hub checks a token by making it again.
3. **Every wrong guess takes the same time.** `compare_digest` does not stop at the first wrong
   character, so response times do not reveal how much of a guess was right.
4. **Headers, not the URL.** URLs end up in access logs, browser history and screenshots.
5. **Safe by default.** Forgetting to set the secret locks every device out instead of letting
   every device in.

### Trade-offs we accept

- **One device's token cannot be cancelled on its own.** Changing `PAIRING_SECRET` cancels all
  tokens, and every device must be paired again.
- Tokens never expire.
- Over `ws://`, Nexus does not encrypt the token itself. Inside Tailscale, WireGuard encrypts
  all traffic. This is one more reason never to open the hub's port to the internet.
- At DEBUG level, the websockets library logs every handshake header, the token included. The
  agent always keeps that library at INFO, and a test checks this. The hub is safe with
  `LOG_LEVEL=DEBUG`, but **do not start uvicorn with `--log-level debug`** where logs are kept
  or shared: uvicorn then prints `authorization: Bearer <token>` (checked on Day 2).

### What we would try next (Day 3 onwards)

Random tokens per device, stored **hashed** in the database, with a "remove device" button and
a last-used time; pairing through a one-time code shown in the phone app; and a log filter that
hides `Authorization` values, in the Day 9 security pass.

---

## ADR-005: Random device tokens, stored hashed in SQLite

**Date:** 2026-12-20 (Day 3, NX-301, NX-304)
**Status:** Accepted. Replaces ADR-004

### Context

ADR-004 made each token from the device's name and one secret, because Day 2 had nowhere to
store tokens. Its weak spot: one device's token could not be cancelled without re-pairing
every device. Day 3 adds the SQLite database, and the phone app (Day 5) needs to read data
with a token of its own.

### Decision

- Pairing a device (`POST /devices`, or `scripts/devices/pair_device.py`) creates a **random token**
  (`secrets.token_urlsafe(32)`, 256 bits). It is shown **once**; the `devices` table keeps
  only its **SHA-256 hash**.
- A device signs in exactly as before: `Authorization: Bearer <token>` and
  `X-Nexus-Device: <id>`. The agent did not change.
- Each device has a **kind**: `laptop` and `phone` may only send status on `/ws/agent`;
  `app` may read devices, status and the live feed.
- `PAIRING_SECRET` becomes the **owner key**: `Authorization: Bearer <PAIRING_SECRET>` with no
  device header may do everything, including pairing, removing and the audit log.
- Removing a device, or pairing it again with `replace`, cancels its token **and closes its open
  connection at once**. Every pairing, removal, connection and refusal goes into `actions_log`.

### Why

1. **Cancel one device on its own.** A lost or leaked token is fixed by removing that device;
   the others keep working.
2. **A stolen database gives away no token.** Only hashes are stored.
3. **Plain SHA-256 is enough.** Slow hashes (bcrypt, argon2) protect short passwords that
   people choose and attackers can guess. A 256-bit random token cannot be guessed, so a fast
   hash loses nothing, and every request stays fast.
4. **Least privilege.** A laptop's token cannot read other devices' data; only the owner can
   pair devices or read the audit log.
5. **No change for the agents.** Same headers, same WebSocket.

### Trade-offs we accept

- The token is shown once. A device that loses it must be paired again with `--replace`.
- Tokens still never expire.
- The owner key travels in a header. That is fine on this laptop and inside Tailscale
  (encrypted by WireGuard), and another reason never to expose the hub to the internet.
- Existing devices had to be paired again once (done for `legion` on Day 3).

### What we would try next

Pairing through a short one-time code shown in the phone app instead of copying a token by
hand; an expiry or "last used" check for tokens; a log filter that hides `Authorization`
values (Day 9 security pass).

---

## ADR-006: Status history in SQLite, live updates pushed over a WebSocket

**Date:** 2026-12-20 (Day 3, NX-301, NX-303)
**Status:** Accepted

### Context

The hub kept only each device's latest report, in memory, so a restart lost everything and
there was no history for charts. The phone app (Day 5) needs to show status the moment it
changes.

### Decision

- Three tables: `devices`, `status` (one row per report: the main numbers in their own
  columns for charts, plus the full report as JSON) and `actions_log` (the audit log).
- Reports older than `STATUS_RETENTION_HOURS` (default 24) are deleted, checked at most every
  10 minutes. One laptop sends about 17,000 reports a day.
- **`/ws/live`**: the app connects once, gets a **snapshot** of every device, then the hub
  **pushes** every new report and every connect and disconnect as it happens.
- Database calls run in a worker thread (`asyncio.to_thread`) so a slow disk never freezes the
  hub. SQLite runs in WAL mode, so reading does not wait for writing.

### Why

1. **Push, not polling.** The app sees a change within milliseconds instead of asking every few
   seconds, and an idle app costs the hub nothing.
2. **Snapshot first, then changes.** The app needs no second request to start, and it
   subscribes before reading the snapshot, so no update falls in between.
3. **Columns for numbers, JSON for the rest.** Charts query plain columns; nothing in the
   report is lost if we need it later.
4. **A slow app cannot slow the hub.** Each app has its own queue of up to 100 updates; when
   it is full, the oldest update is dropped, never the newest.

### Trade-offs we accept

- One row every 5 s per device: about 17,000 rows a day per laptop, kept for 24 h by default.
- Tables are created with `create_all`, which adds new tables but cannot change existing ones.
  A migration tool (Alembic) comes when a table first needs to change.
- If the hub is killed hard, the agent's "disconnected" entry never reaches the audit log.

---

## ADR-007: Remote actions over the agent's WebSocket, with a confirmation step

**Date:** 2026-12-20 (Day 4, NX-401 to NX-405)
**Status:** Accepted

### Context

The owner wants to see a laptop's processes, close one, and open an app from the phone. The
laptops sit behind home or campus networks, and we never open router ports. Closing a process
loses unsaved work, so it must not happen by a mis-tap.

### Decision

- **Commands travel down the agent's own WebSocket** (`/ws/agent`), which is already open for
  status. Each command has a random id; the agent's `CommandResult` carries it back, and the
  hub hands it to the HTTP request waiting for it (`hub/devices/commands.py`). No answer within
  `COMMAND_TIMEOUT_SECONDS` (10) means "failed, it may still have happened".
- **Three commands for now:** `list_processes`, `kill_process` (PID + name), `open_app` (a name
  from the laptop's own `AGENT_APPS` list).
- **Confirmation (NX-403):** a risky action (`kill_process`; later shutdown, restart, delete) is
  answered with **202 and an action id**. Nothing is sent to the laptop until
  `POST /actions/{id}/confirm`, by **the same caller**, within `ACTION_CONFIRM_SECONDS` (60).
  Waiting actions live in memory, so a hub restart cancels them all.
- **Defence in depth:** the hub refuses Windows system processes; the agent refuses them again,
  refuses to close itself, checks that the PID still has the expected name, and opens only apps
  on its own list. The hub never sends a path or a command line.
- **Audit (NX-404):** `action.requested`, `action.refused`, `action.cancelled`,
  `action.expired`, `action.kill_process` / `action.open_app` with `ok` or `error`, and the
  same steps pushed to apps on `/ws/live`.
- **Start at logon (NX-405):** a Task Scheduler task running `pythonw -m agents.windows` as the
  signed-in user, started again within a minute if it stops (Windows looks every minute; its own
  "restart on failure" did not bring back a crashed hub), logging to `logs/agent.log`.

### Why

1. **No new port or connection.** The laptop dials out once; the hub talks back on that line.
   Works behind any router and through Tailscale.
2. **Request and answer feel like one HTTP call** to the app, thanks to the command id.
3. **Two steps stop accidents.** A stray tap or a replayed request cannot close anything by
   itself; the confirmation also expires.
4. **The laptop does not trust the hub blindly.** If the hub, or a token, were ever misused,
   the agent still refuses system processes and unknown programs: an allowlist is far safer
   than "run whatever command arrives".
5. **A logon task, not a service.** A Windows service runs in a hidden session 0, so an opened
   app would never appear on the screen; a logon task runs on the user's desktop without admin
   rights.

### Trade-offs we accept

- Closing is immediate (`TerminateProcess`): no "save your work?" prompt. The confirmation is
  the protection.
- Waiting confirmations are lost on a hub restart (on purpose).
- An agent that times out may still finish the action; the message says so.
- The PIN lock on the phone (NX-504) adds a second factor for control actions on Day 5.

## ADR-008: Phone app v1: Expo, secrets in SecureStore, a PIN before every action

**Date:** 2026-12-20 (Day 5, NX-501 to NX-505)
**Status:** Accepted

### Context

The phone is the remote control. It holds a token that can close processes on the laptops,
and a phone can be lost or picked up by someone else. It must work on mobile data, and we also
want to try it quickly in a browser on the Legion while building it.

### Decision

- **Expo (React Native, TypeScript)**, one code base, run through Expo Go during the sprint.
  Plain React state and a small state machine in `App.tsx`; no navigation or state library yet.
- **Logic apart from screens:** pure functions in `src/logic.ts`, the hub client in
  `src/api.ts` (with an injectable `fetch`), the PIN rules in `src/pin.ts`; all three are
  covered by jest tests that need no phone.
- **Secrets in SecureStore** (Android Keystore): the hub address, device id and token. The
  token always travels in headers (`Authorization` and `X-Nexus-Device`), never in a URL.
- **PIN (NX-504):** 4 to 8 digits, stored only as a salted SHA-256 hash. Every control action
  (close a process, open an app) asks for it in a confirm sheet. Five wrong tries lock it for
  30 seconds. For closing a process the sheet *is* the hub's confirmation step (ADR-007): the
  hub has already answered 202, and the app confirms only after the right PIN; Cancel calls
  `/cancel`.
- **Live data:** on the phone a WebSocket to `/ws/live` with the token in headers, reconnecting
  with backoff (1 s up to 30 s). In a browser, which cannot put headers on a WebSocket, the app
  asks `GET /devices` every 5 seconds instead.
- **Web preview only through CORS_ORIGINS:** the hub allows browser pages from other origins
  only when `CORS_ORIGINS` is set; it is empty by default, and the phone app does not need it.
- **Over Tailscale (NX-503):** the hub address is `http://<legion-tailscale-name>:8000`; no
  port is opened on any router.

### Why

1. **Expo is the agreed stack** and lets a student ship to an Android phone without Android
   Studio builds.
2. **Testable without a device:** the parts that can go wrong quietly (labels, sorting, PIN,
   error messages) are pure TypeScript with 24 tests.
3. **Two locks on risky actions:** the hub's confirmation stops replays and stray requests; the
   PIN stops a person who is holding an unlocked phone. Hashing with a salt means the PIN is not
   readable from storage.
4. **No token in URLs:** URLs end up in logs and history; headers do not.

### Trade-offs we accept

- A 4-digit PIN is weak against someone who can copy the phone's storage and try all 10,000
  hashes offline; it is meant against casual use of an unlocked phone. Biometrics can come later.
- Opening an app is not "risky" on the hub, so its PIN check lives only in the app.
- The browser preview polls every 5 s instead of being live.
- HTTP (not HTTPS) inside Tailscale: Tailscale already encrypts the traffic end to end.

## ADR-009: The phone as a device: its own kind, its own reports, ring and map

**Date:** 2026-12-20 (Day 6, NX-601 to NX-604)
**Status:** Accepted

### Context

Day 6 makes the Android phone report itself (battery, place) and makes it findable when lost
(ring it from a laptop). The same Expo app is already the remote control. A phone has no CPU,
RAM or process list, and Expo Go (our sprint runtime) cannot run background tasks on Android.

### Decision

- **A new device kind `phone`:** the Nexus app on the Android phone. It reports itself *and*
  may read and control, with one pairing and one token. Kind `app` stays remote-control only
  (for example a browser); a `laptop` only reports.
- **Its own report and table:** `PhoneReport` (model, Android version, battery with 5 states,
  optional location, `background` flag) goes into a new `phone_status` table, not into the
  laptops' `status` table. `create_all` adds the table; no migration needed.
- **Same transport as the laptops:** while the app is open it keeps `/ws/agent` open and sends a
  report every minute and when the charger goes in or out. For background work there is
  `POST /agent/report` (one report over HTTP; it does not mark the device online).
- **Ring (NX-603):** a new action `ring_phone` (5 to 120 s). Not risky, so no hub confirmation,
  but the app asks for the PIN first (ADR-008). Actions are checked against the device kind:
  ring goes only to phones, close/open apps only to laptops (otherwise 400 and an
  `action.refused` audit line). The sound is our own generated alarm (`assets/ring.wav`) plus
  vibration, and a full-screen Stop button.
- **Map (NX-602):** OpenStreetMap's embed page in a WebView (an iframe on web), plus an "Open in
  Maps" link. No API key, nothing to pay.
- **Location:** only "while using the app", balanced accuracy (every minute or 25 m), only if
  the owner allows it.
- **Background (NX-604):** an Expo background task (Android WorkManager, about every 15 min)
  that sends one report. It needs our own app build; in Expo Go the app says so, and the
  background modules are not even loaded (they would crash Expo Go at start).

### Why

1. **One token per real device** keeps the security model simple: the phone is one device that
   can do two jobs.
2. **Separate tables** keep each report's columns honest instead of half-empty rows.
3. **Kind checks on the hub**, not just in the app, so a wrong client cannot ring a laptop or
   kill a process on a phone.
4. **Free and local-first:** OpenStreetMap needs no key; our own sound has no copyright question.

### Trade-offs we accept

- **Privacy:** the map tiles are fetched from OpenStreetMap, which therefore sees the area being
  shown (not who we are). The coordinates themselves stay on our hub.
- Android plays the alarm on the media stream: with media volume at zero only the vibration
  works.
- Until we make our own build, the phone reports only while the app is open.
- Background reports come when Android allows (15 min at best, later with battery saver).

## ADR-010: The owner's new app UI on top of the tested hub code

**Date:** 2026-12-22 (Day 6, NX-601 to NX-604)
**Status:** Accepted

### Context

App v1 worked but had two plain screens. The owner designed a full app (Expo Router, glass
design, five themes, tabs Home / Assistant / Basket / Life / More) in another chat. It was built
on demo data, for a planned `/api/v1` API that differs from our hub, and with Google Maps.

### Decision

- **The new UI becomes `mobile/`**; v1's screens are gone, its tested hub code stays underneath.
- **One interface, two hubs:** every screen talks to `ApiClient` (`lib/api/client.ts`). The real
  client uses our hub; the mock client is the demo hub.
- **An adapter instead of a new API:** `lib/hub/adapter.ts` translates the hub's JSON to the
  screens' shapes. It is pure and tested. The hub did not change.
- **Honest demo data:** a feature the hub does not have yet shows sample data with a "Demo data ·
  real on Day N" note. Lock, Shut down and Scenes say they come later.
- **OpenStreetMap, not Google Maps** (ADR-009), and location only "while using the app"; the
  design had asked for "all the time".
- **The confirm sheet names the action**, for example "Close chrome.exe (PID 42) on legion?".
- **PIN:** closing an app needs the PIN and the hub's confirmation. **Open app and Ring run
  without the PIN**, as the new design intends: they cannot lose work. This changes ADR-008 and
  ADR-009, where every control action asked for it.

### Why

1. **Translate at the edge:** when the hub's format changes, one tested file changes, not forty
   screens.
2. **Swap one feature at a time:** Days 7 to 14 each move one feature from the demo hub to the
   real one, and the app always runs.
3. **Say what is not real:** sample numbers that look real would mislead the owner and anyone
   who sees a demo.

### Trade-offs we accept

- Someone holding the unlocked phone can open an allowed app or ring a phone without a PIN. They
  cannot close anything.
- The demo hub is about 1,400 lines that must keep matching the interface until it is replaced.
- OpenStreetMap's embed page now draws with WebGL (MapLibre), so the map needs a web view that
  supports it.
- The Android build is heavier (96 MB) and must be built from a short path (`mobile/README.md`).

## ADR-011: The brain reaches the devices through MCP, with the caller's own rights

**Date:** 2026-12-22 (Day 7, NX-701 to NX-703)
**Status:** Accepted

### Context

The model has to turn "is my phone charging?" into something the hub can do. It needs tools, and
the plan says MCP (Model Context Protocol), the standard way for models to find and call them.

### Decision

- **An MCP server per subject** (`mcp_servers/device`, later `music`, `notes` ...). Each defines its
  tools once: names, descriptions, typed arguments.
- **It runs inside the hub, in memory,** a fresh one per question. No extra process, no port.
- **It is tied to the caller.** The server gets a backend that acts as the phone (or owner) who
  asked and goes through the same `submit_action()` as the app's buttons.
- **`close_app` only proposes.** The answer carries a `pending_action`, and the app shows its
  Confirm button and PIN pad.
- **After an action the hub writes the answer,** from the real result. The model writes only
  answers to questions.

### Why

1. **One place for safety.** The assistant cannot do more than the person asking could do by hand.
2. **A 3B model says "I closed Spotify" while the action still waits for the PIN.** A sentence
   like that must not reach the owner, so it does not write it.
3. **MCP keeps the tools reusable:** the same server could be used from another MCP client.
4. **In memory is fast:** the protocol costs a few milliseconds per question.

### Trade-offs we accept

- The tools live and die with the hub. A server that needs its own process (or another laptop)
  would have to be started and secured separately.
- The assistant has no memory: every question stands alone.

## ADR-012: `qwen2.5:3b` stays the brain, with plain rules around it

**Date:** 2026-12-22 (Days 7 and 10, NX-704, NX-1001 to NX-1003)
**Status:** Accepted

### Context

The owner asked for the model with the best balance of quality, speed and GPU memory. We had
`qwen2.5:3b` and the bigger `qwen3:4b` on the laptop, and a set of test commands to compare them.

### Decision

Keep `qwen2.5:3b` (2.2 GB on the GPU, 0.3 s per answer) and fix its weak spots with small rules
in code instead of a bigger model:

- **Tools by topic** (`hub/brain/topics.py`): music and scene tools are offered only when the
  question sounds like them.
- **Compare the tool call with the question** (`hub/brain/checks.py`): never close an app nobody
  named; "the laptop" without a name means the one that is on.
- **No model where the answer is fixed** (`hub/brain/shortcuts.py`): "Shut down the Legion" gets
  "Nexus cannot do that yet"; "Thanks!" gets an answer without tools.
- **Tell it once more:** after an empty answer it gets the list of its tools and one more try.

### Why

1. **Measured, not guessed.** `qwen3:4b` always thinks first and did not finish the test set in
   three minutes; `qwen2.5:3b` needs half a minute for all 98. For a command, slow is wrong.
2. **Every extra tool costs a small model accuracy.** Eight tools instead of four: 62 of 62 right
   became 57, with mistakes in questions that have nothing to do with music.
3. **A rule is cheap, fast and testable.** Each one is a few lines with its own unit test.

### Trade-offs we accept

- Rules are English only and match words, not meaning. A wrong match costs little: one group of
  tools more, or "cannot do that yet".
- The test set was written by us. The honest number is the first try on questions the rules had
  never seen: 22 of 24 ([evaluation.md](../results/evaluation.md)).

### What we would try next

`granite4.2:3b` (2.2 GB) and `qwen3.5:2b-q4_K_M` (1.9 GB): newer, the same size, and made for tool
calling according to their makers ([models.md](../guides/models.md)). One command compares each on *our*
questions: `scripts\evaluate\eval_assistant.py --model <name>`.

## ADR-013: Speech is part of the hub and runs on the CPU

**Date:** 2026-12-22 (Day 8, NX-801 to NX-805)
**Status:** Accepted

### Context

The architecture planned an MCP server for speech that loads its models on demand.

### Decision

- **Not an MCP server** but a module, `hub/speech/`. The model never decides to listen or speak:
  the hub always does it, before and after the brain. A tool nobody calls is no tool.
- **Both models stay loaded in normal RAM** and run on the CPU (ADR-002).
- **One request does it all:** `POST /assistant/voice` takes the recording and returns the text
  that was heard, the answer, and an address for the spoken answer.
- **Spoken answers are cut to 220 characters** (about 14 s) at the end of a sentence. The screen
  shows everything.
- **The wake word listener is its own program** (`agents/wake/`), off until started. It throws
  away all sound before the wake word on the laptop itself.

### Why

1. Loading Whisper takes 2 to 3 s. On every question that would double the wait.
2. The GPU stays free for the brain; the CPU is idle while the brain answers.
3. Reading a list of apps aloud took 23 s. Nobody listens to that.
4. A microphone that is always on should be a choice, so it is not part of the hub.

### Trade-offs we accept

- The hub needs about 0.5 GB of RAM with both models loaded (`SPEECH_PRELOAD=false` loads them on
  first use).
- Hearing takes 2 s of the 3 s a spoken question needs. On the GPU it would be faster, but Whisper
  needs NVIDIA libraries that are not installed, and memory the brain uses.
- English only, and "Hey Jarvis" instead of "Hey Nexus" until we train our own wake word.

## ADR-014: A scene is a list in `.env` that can only open apps and play music

**Date:** 2026-12-22 (Day 9, NX-901)
**Status:** Accepted

### Context

"I'm home" should open the work apps and the music, from a tap or a sentence. The app's design had
four scenes that did nothing.

### Decision

- `SCENES=home=vscode,chrome,music;focus=music-off,vscode`: names and steps, in the same style as
  `AGENT_APPS`. A step is an app the laptop allows, or music.
- **No PIN and no confirmation**, like Open app.
- **A step that fails does not stop the others,** but then the scene is not "done", and the answer
  says what worked and what did not.
- The app shows the hub's scenes instead of a built-in list.

### Why

1. **It cannot lose work by design:** there is no step that closes something. A new kind of step
   would have to be written, not typed into a setting.
2. A setting is enough for one owner. An editor in the app would need its own screens and rights.
3. Half a scene is better than none, as long as it says so.

### Trade-offs we accept

- Changing a scene means editing `.env` and restarting the hub.
- It runs on the first laptop that is online, not on several.

## ADR-015: Spotify is optional and signs in with PKCE

**Date:** 2026-12-22 (Day 9, NX-902)
**Status:** Accepted

### Context

Play, pause and search need Spotify's Web API: an account with Premium, an app registered by the
owner, and permission from Spotify's sign-in page. It is the first cloud service in Nexus.

### Decision

- **Off until set up.** Without `SPOTIFY_CLIENT_ID` not one request leaves the hub, and "I'm home"
  opens Spotify's page instead.
- **Our own small client** (`hub/spotify/`, two files on `httpx`) instead of a library.
- **Sign-in with PKCE** (`scripts/setup/spotify_login.py`): the owner signs in on Spotify's own page, and
  Nexus gets a token through `http://127.0.0.1:8888`. There is no client secret.
- **The token is kept in the user folder** (`~/.nexus/spotify.json`), outside the repo and OneDrive.

### Why

1. Local-first stays true: everything else works without it.
2. PKCE is made for programs that cannot keep a secret. The proof is a fresh random number each
   time, so there is nothing to leak.
3. We need four requests. A library would bring many more, and its own way to store tokens.

### Trade-offs we accept

- Spotify allows remote play and pause only with Premium, and signs Nexus out after 180 days.
- Spotify sees what is played and searched. That is its job, but it is not local.

## ADR-016: The hub guards its own door

**Date:** 2026-12-22 (Day 9, NX-903, NX-904)
**Status:** Accepted

### Context

The security review found that Windows let the home network reach port 8000, although our firewall
rule says Tailscale only ([security.md](security.md)). There were also no limits of any kind.

### Decision

- **`hub/security/guard.py` looks at every request and WebSocket first:** is the address this laptop or
  Tailscale, and is it asking too often?
- **Plain ASGI middleware**, not a check in each route.
- **Counts per address, in memory,** in a small class of our own instead of a package that wants Redis.
- **Sizes** use FastAPI's own `max_body_size`.
- **Open connections check their token again** every 10 s.

### Why

1. **Two locks on the door.** The firewall can be changed by one click in a pop-up; the hub cannot.
2. **A new route cannot forget it.** A test walks through all routes as well.
3. The owner is one person with a handful of devices: memory is enough, and a restart resets it.

### Trade-offs we accept

- A device that is not on Tailscale can never use the hub, not even at home.
- The limits are per address, so the programs on the Legion share one (300 a minute is plenty).

## ADR-017: The basket is a table plus files

**Date:** 2026-12-23 (Day 11, NX-1101)
**Status:** Accepted

### Context

Photos of meals and receipts arrive during the day, and models read them at night (Day 13), because only
one big model fits on the GPU.

### Decision

- **One table `basket`** for meals, receipts and notes, with a status: pending, processed or failed. That
  *is* the queue.
- **Photos are files** in `data/photos/`, under a random name that the hub picks.
- **The request's body is the photo itself,** like a recording. The first bytes must be those of a JPEG, PNG or
  WebP; the limit is 12 MB.
- **The phone says when its day starts and ends.** The hub does not guess its time zone.

### Why

1. A queue program (Redis, Celery) is one more thing to run. For one person, a table is enough, and it
   survives a restart.
2. Pictures inside SQLite make the database big and slow to copy.
3. A sender can claim any file name or type. Not using either means nothing can be written outside the folder, and
   no web page or program can pose as a photo.

### Trade-offs we accept

- A backup needs the database *and* the folder.

## ADR-018: Notes live in SQLite; ChromaDB only finds them

**Date:** 2026-12-23 (Day 11, NX-1102, NX-1103)
**Status:** Accepted

### Context

"Car repair" should find "service the bike". Word search cannot do that. An embedding model turns a text into
768 numbers, and texts that mean the same get similar numbers.

### Decision

- **SQLite keeps the notes.** ChromaDB (`data/chroma/`) keeps only their numbers.
- **Before every search the two are compared,** and new or changed notes are embedded.
- **Our own Ollama model** (`nomic-embed-text`) makes the numbers, not ChromaDB's default one. Telemetry is off.
- **Below 0.55 similarity a note does not count,** unless it holds the very words (for names).
- **The hub decides who writes.** A question never gets the `save_note` tool, and "Save a note: ..." is saved word for
  word without asking the model.

### Why

1. One source of truth. If the index breaks, delete the folder and it is rebuilt.
2. A note written while Ollama is off is not lost; the next search picks it up.
3. The embedding model needs 0.4 GB, so it fits beside the brain, and it leaves the GPU after 2 minutes.
4. A diary should keep what was said. The 3B model likes to improve it, and once it made a note up.

### Trade-offs we accept

- ChromaDB brings 30 more packages. For a few hundred notes plain `numpy` would do; ChromaDB is the usual tool
  for this and keeps working with many more.
- 0.55 comes from 20 questions. It still lets some near misses through ("my dentist appointment" finds the job
  interview), so the assistant is told to answer only from what the notes say.

## ADR-019: Routines ring on the phone; places never leave it

**Date:** 2026-12-23 (Day 12, NX-1201 to NX-1204)
**Status:** Accepted

### Decision

- **The phone plans the reminders itself** (local notifications). The hub only stores the routines.
- **A check-in is stored only when it is answered.** "Not answered" is worked out, never saved.
- **An answer keeps the routine's name,** so last week's report is still right after a routine is deleted.
- **Home and college are saved only on the phone.** Android watches two circles of 200 m, and the hub hears "left
  home at 08:40", never where home is. This is off until the owner turns it on, and entries are deleted after 90 days.

### Why

1. A reminder must ring when the laptop is off or the phone has no internet.
2. Android's own geofence uses far less battery than asking for the position all the time.
3. Where somebody lives is the most private thing here, and the hub does not need it.

### Trade-offs we accept

- It needs the "Allow all the time" location permission, which Nexus avoided until now.
- Android can report a crossing a few minutes late.

## ADR-020: Photos are read at night, one model at a time

**Date:** 2026-12-23 (Day 13, NX-1301 to NX-1305)
**Status:** Accepted

### Decision

- **One batch at 02:00** (`NIGHTLY_AT`), or when the owner taps "Read now": first all receipts, then the brain
  leaves the GPU, then all meals, then the brain comes back.
- **PaddleOCR runs in its own process,** which ends after the batch.
- **For the total of a receipt, printed "Total" lines decide.** The model only chooses between numbers that are
  really on the paper.
- **Calories are a range,** from our own table, not from the model.

### Why

1. The meal model and the brain do not fit into 6 GB together. Loading each once for all photos costs 9 s a night
   instead of 9 s for every photo.
2. A process that ends gives all its memory back. Inside the hub, PaddleOCR would keep its memory all day.
3. The model took "Cash" or "Change" for the total. Rules are better at that, and the model is better at names.
4. A photo does not show how much oil is in a curry. One exact number would be a lie.

### Trade-offs we accept

- A photo is read hours later, unless you ask for it. During a batch the assistant answers slowly.
- The nutrition table is approximate (see `data/README.md`).
- The meal model finds about two thirds of the foods (ADR-022), so its calories are a hint.

## ADR-021: The hub counts, the brain only writes

**Date:** 2026-12-23 (Day 14, NX-1401, NX-1402)
**Status:** Accepted

### Decision

- **Python adds up the day and the week.** The brain gets finished facts ("slept 7.5 hours") and writes one or two
  sentences.
- **Every sentence is checked.** Each number must be one we gave it, and it may not judge ("great job", "too
  much"). If the check fails, the hub writes a plain sentence itself.
- A finished summary is stored, and written again only when the facts change.

### Why

1. A 3B model adds up badly and likes to praise. Both are worse than a dry sentence.
2. The check makes a wrong number impossible to miss, so the report can be trusted.

## ADR-022: `qwen3-vl:4b-instruct` reads the meals

**Date:** 2026-12-23 (NX-1302, NX-1404)
**Status:** Accepted, replaces `qwen2.5vl:3b`

### Decision

- The meal photos are read by `qwen3-vl:4b-instruct` (`VISION_MODEL` in `.env`), only in the batch.
- We take the "instruct" version, not the "thinking" one: the brain test showed that a thinking model is too slow here.

### Why

1. Same 10 test photos, same question: 64% of the foods found instead of 52%, calories 27% off instead of 39%.
2. Nearly the same size (3.3 GB) and speed (2.2 s for each photo).

### Trade-offs we accept

- It takes 4.2 GB of the GPU, and the batch reaches 5.4 of 6 GB. A bigger model would not fit.
- It misses about one food in three, or calls it by another name. Changing the foods by hand in the app
  would help, and is not built.

## ADR-023: Routines by voice: rules find the time, the model finds the name

**Date:** 2026-12-23 (Day 15)
**Status:** Accepted

### Decision

- A `routine` MCP server with two tools: `add_routine` and `list_routines`.
- **The time and the days are read from the owner's own words by plain rules** (`hub/brain/when.py`). Whatever time the
  model writes is thrown away. Without a time, Nexus asks for one instead of guessing.
- The title must be made of the owner's words, or the call is refused.
- **Questions about routines do not use the model at all.** The hub knows the answer.
- Changing and deleting stay in the app, where you see what you touch.

### Why

1. A small model turns "7 PM" into 07:00 now and then. A reminder at the wrong time is worse than none.
2. In the real app the model took "Did I drink water today?" for a question about food, and refused.

### Trade-offs we accept

- Only things that repeat. "Remind me to call mom at 6" gets a clear "not yet".
- "Did I drink any water?" works, "Have I drunk enough?" does not: the words of the routine must be in the question.

## ADR-024: Start at sign-in on Windows; containers are optional

**Date:** 2026-12-23 (Day 15)
**Status:** Accepted. The container files are **not tried yet**

### Decision

- On the Legion the hub starts with a logon task (`scripts/setup/install_hub_task.ps1`), like the agent.
- `docker-compose.yml` runs the hub and Ollama on another computer. The agents stay outside, because they must see
  the real windows and programs.
- The container's port is open on that computer only. For the phone, `NEXUS_BIND` is set to its Tailscale address.
- The image gets named files only (`.dockerignore` starts with "nothing"), and only the settings it needs. `.env`, the
  database and the agent's token cannot end up in it. It does not run as root.

### Why

1. Docker on Windows needs WSL and more memory, and the GPU has only 6 GB. A logon task needs nothing.
2. The compose file shows how the project moves to a small Linux server later.

### Trade-offs we accept

- **Docker hides who is calling**, so the hub's address check cannot help there ([security.md](security.md)).
- Docker is not installed on the Legion. A test checks the settings, and pip confirmed that all 135 packages exist for
  Linux, but nobody has built the image yet.

## ADR-025: The lion: live 3D in a web page, with a picture as the safety net

**Date:** 2026-12-27
**Status:** Accepted

### Decision

- The owner's new design is the default look: a lion made of 127,000 soft points (a "Gaussian splat"), with the devices on top.
- The lion is **one offline HTML file** (`mobile/assets/lion/stage.html`) in a WebView, drawn with plain WebGL. The rest of the
  app stays React Native. `npm run build:stage` packs the file from `mobile/stage/`.
- The page only draws. It may load nothing from the internet, and the app checks each message it sends.
- The app falls back to **a still picture** if the lion cannot start, if it is slow, or if two starts in a row never finished.
  It stops drawing when Home is not visible. More → Live 3D lion switches it off.
- The mic moved into the bottom bar. Hold it on any tab: the lion turns into a ring that moves with your voice.

### Why

1. The design was already written for the browser. A native 3D engine means a new big library, for the same picture.
2. On Day 6 a heavy screen froze the whole phone. A screen that can freeze needs a way out that does not need that screen.
3. The light means something: it goes out when the hub is not connected, and it changes with the last scene.

### Trade-offs we accept

- About 3 MB more in the app, and more battery while Home is open.
- The model is under a Creative Commons licence (CC BY), so the names of its makers stay in the app (More → About) and in the README.

## ADR-026: Pair a phone with a QR code and a one-time code

**Date:** 2026-12-27
**Status:** Accepted. For phones it takes the place of typing an address, a device id and a long token (ADR-005 still decides what a token is)

### Decision

- `Pair a phone.cmd` (`scripts/devices/pair_phone.py`) shows a QR code. It holds the hub's Tailscale address and a **one-time code**.
- **The app has its own scanner.** It reads the QR code, swaps the code for the phone's own token (`POST /join`) and is connected,
  with no more taps. The same address and code can be typed.
- The phone's own camera works too: it opens `GET /join` on the hub, whose button opens the app.
- The code has 8 characters, works once and for 10 minutes. Only its hash is stored, and wrong tries are limited like wrong tokens.
- Scanning in the app connects at once, because pointing the camera at the laptop is the owner's yes. A link from outside the app
  never does: any web page could hold one, so the owner sees the address and taps Connect.

### Why

1. The owner found the old way too complicated, for himself and for others.
2. **Why not e-mail or an OTP by SMS?** Both need a server or a paid service on the internet. Nexus has neither, on purpose.
3. **Why does it work from everywhere?** The Tailscale address of the laptop never changes. The QR code is needed once, not at
   each start.
4. OpenCV (already there for receipts) draws the code, so the hub needs no new package.
5. The first version used only the phone's own camera, to save a package. The owner asked for a scanner inside the app: fewer
   steps, and nobody has to know which app to open.

### Trade-offs we accept

- One more package in the app (`expo-camera`, by the Expo team). On Android it reads codes with Google's ML Kit, on the phone
  itself; the picture is not saved or sent, but ML Kit may send Google anonymous usage numbers. The app file grew from
  105 to 128 MB.
- Each phone still needs the Tailscale app, signed in to a network that may reach the laptop.
- Whoever sees the screen in those 10 minutes and is in the private network could take the code. The owner's phone then fails
  to connect, and `pair_phone.py` cancels the stranger's token.

## ADR-027: Files sorted into folders by topic

**Date:** 2026-12-27
**Status:** Accepted

### Decision

- `hub/` had 19 loose files, `tests/` 40 and `scripts/` 19. They are in folders now, one per topic: `hub/devices`, `hub/security` and
  `hub/brain`; the tests use the same names; the scripts are sorted by when you need them (`setup`, `devices`, `evaluate`).
- Nothing changed in what the code does: only places, imports and links. Two files got clearer names: `security.py` is `security/tokens.py`,
  and `assistant.py` is `brain/api.py`, like in the other folders.

### Why

1. A visitor should find "who may talk to the hub" without opening 19 files.
2. **Why by topic, and not `routes/`, `models/`, `services/`?** One feature is then in one folder. A change to pairing touches `security/`, not
   three places.

### Trade-offs we accept

- Older commits and notes name the old places. `git log --follow <file>` still shows a file's whole history.

## ADR-028: One setup for people and for AI helpers

**Date:** 2026-12-27
**Status:** Accepted

### Decision

- One script does the setup: `scripts/setup/setup.ps1` (or a double click on `Set up Nexus.cmd`). It checks the computer, installs the
  packages, makes `.env` and downloads the models. It can be run again at any time.
- `AGENTS.md` tells an AI helper the same steps in order, what belongs to the person, and what it must never show. Codex reads this file by
  itself; `CLAUDE.md` points to it for Claude Code.
- A graphics card is optional. `scripts/evaluate/benchmark.py` measures Nexus with it and without it.

### Why

1. A friend or a recruiter should get from "clone" to "it works" without reading ten pages.
2. **Secrets never pass the screen.** Before, `pair_device.py` printed a token to copy into `.env`. An AI helper would have read it, and it
   would have stayed in the chat. `make_env.py` writes the secret and the token straight into the file.
3. The script installs no programs. It names what is missing and where to get it, and the person decides.

### What it costs

The packages need Python 3.11 to 3.13, and the setup is for Windows only, like the laptop agent.

## ADR-029: The app as a download, with our own signing key

**Date:** 2026-12-27
**Status:** Accepted

### Decision

- The finished app is a file on the project's GitHub page (Releases). Building it needs Android Studio and a lot of time; nobody does that just to look.
- It is signed with our own key. Until now it used the test key that comes with every React Native project. That key is public, so anybody
  could have made a fake update that Android accepts, with access to the pairing token on the phone.
- `mobile/scripts/release-apk.ps1` builds it. The key stays in the owner's user folder, never in git.

### What we found inside our own app

Before the upload, the APK was searched like the code before. No key and no token, but two private details: the
laptop's Tailscale address, which React Native writes into every build, and the Windows user name, in the paths that C++ keeps for error
messages. Two build settings take them out.

### What it costs

A phone with the older app has to install it anew and pair again, once, because the key changed. If the key gets lost, no update is possible.
