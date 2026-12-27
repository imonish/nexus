# Progress log

One entry per day: what was done, what is blocked, ticket IDs.

---

## Day 1 (2026-12-19): Kickoff and environment setup

Sprint 1 · Device hub · budget 5.5 h

### Tickets

| Ticket | Title | Status | Notes |
|--------|-------|--------|-------|
| NX-101 | GitHub repo and folder structure | ✅ Done | Folders with READMEs, `.gitignore`, `.env.example`, MIT `LICENSE`, `CLAUDE.md`, all committed. On GitHub since 2026-12-27: <https://github.com/imonish/nexus>. |
| NX-102 | Python and Node environments | ✅ Done | Python 3.11.9, Node 26.13.0, npm 11.20.0, Git 2.56.0. `.venv` + pinned `requirements.txt`, `hub/config.py`, `GET /health`. Expo CLI runs (`create-expo-app --help`). |
| NX-103 | Ollama and the brain model | ✅ Done | Ollama 0.40.24 installed, `qwen2.5:3b` pulled. `scripts/setup/check_ollama.py` got a reply in 0.23 s at 128 tokens/s. ADR-001 updated with the measurements. |
| NX-104 | Tailscale network | 🟡 Docs done, manual steps open | `docs/guides/setup-tailscale.md` checklist and `scripts/run_hub.ps1`. Tailscale is not installed on any device yet. |
| NX-105 | Architecture diagram and README | ✅ Done | `docs/design/architecture.md` (Mermaid + one paragraph per component) and full `README.md`. |

### Verified today

- `pytest`: 17 passed (health endpoint, config loading, Ollama check, model checks and the
  download script, all with a fake Ollama).
- `ruff check` and `ruff format --check`: clean.
- `scripts/run_hub.ps1` started the hub; `http://127.0.0.1:8000/health` returned
  `{"status":"ok","service":"nexus-hub","version":"0.1.0"}`.
- `scripts/setup/check_ollama.py` with Ollama not running: prints a clear error and exits with code 1.
  With Ollama running: a one-sentence reply in 0.23 s.
- `scripts/setup/check_models.py`: all nine models pass.
- `scripts/setup/download_models.py` run again with everything present: 19 s, nothing downloaded twice.

### Extra: every AI model installed and tested

- Downloaded all nine models on the model list, about 10 GB: brain, speech to text, text to
  speech, notes search, receipt OCR and meal photos, plus the wake word and two backups.
- New scripts with tests: `scripts/setup/download_models.py`, and `scripts/setup/check_models.py` with its
  checks in `scripts/setup/model_checks.py`.
- All nine pass their smoke test. Speeds, GPU memory and the problems we fixed are in
  [models.md](guides/models.md). Speech and OCR run on the CPU: ADR-002 in [decisions.md](design/decisions.md).
- **Main finding:** the brain (2.1 GB) and the meal-photo model `qwen2.5vl:3b` (4.0 GB) cannot
  share the 6 GB GPU. Ollama swaps them by itself, and the brain takes ~3 s to come back.
  The notes-search model and `moondream` fit next to the brain. This supports running photos in
  the nightly batch.

### Definition of done

- [ ] Repo pushed to GitHub with the full folder structure: committed locally, push pending (owner)
- [x] `pytest` passes
- [x] `GET /health` works on the Legion at `http://localhost:8000/health`
- [x] `python scripts/setup/check_ollama.py` prints a reply and response time
- [ ] The same `/health` URL opens from the phone over Tailscale: needs Tailscale + firewall rule
- [x] `docs/progress.md` updated

### Blocked / waiting on the owner

- **Tailscale** on the Legion, Yoga and phone, plus the firewall rule: follow
  `docs/guides/setup-tailscale.md`.
- **GitHub push:** create an empty repo called `nexus` on github.com (no README, licence or
  `.gitignore`; the repo already has them), then push the local commits to it.

### Notes

- The Mermaid diagram was not rendered locally (no network in the preview); check it on GitHub
  after pushing.
- pytest shows one warning from Starlette: using `httpx` with its test client is deprecated in
  favour of `httpx2`. Harmless for now; revisit when we next touch test dependencies.

### Measurements (brain, `qwen2.5:3b`)

| Metric | Value |
|--------|-------|
| First response time (includes model load) | 3.7 s; 87.8 s on the very first run after the download (44.2 s of it loading) |
| Warm response time | 0.23 s for a one-sentence answer |
| Generation speed (tokens/s) | 128 |
| VRAM used by `qwen2.5:3b` (`nvidia-smi`) | 2.1 GB (2.0 GB in `ollama ps`) |

### Next: Day 2

Laptop agent (`agents/windows/`): read system status with `psutil` and report it to the hub.

---

## Day 2 (2026-12-20): Windows laptop agent

Sprint 1 · Device hub

### Tickets

| Ticket | Title | Status | Notes |
|--------|-------|--------|-------|
| NX-201 | Battery, charging, CPU, RAM, uptime | ✅ Done | `agents/windows/collector.py`, plus disk use and the computer's name. psutil cannot tell "charging" from "plugged in and full", so the field is called `plugged_in`. |
| NX-202 | Running processes | ✅ Done | Name, PID, CPU (a share of the whole CPU, as in Task Manager) and memory. Sends the total count and the 15 busiest. |
| NX-203 | Status JSON to the hub every 5 s | ✅ Done | WebSocket `/ws/agent` on the hub; shared message models in `hub/devices/protocol.py`; per-device pairing tokens (`hub/security/tokens.py`, `scripts/devices/pair_device.py`); `GET /devices` and `scripts/devices/show_devices.py` to see the result. ADR-003, ADR-004. |
| NX-204 | Auto-reconnect when the hub is offline | ✅ Done | Waits about 1, 2, 4 … at most 30 s between tries. Stops with a clear message if the hub refuses its token. Tested by killing and restarting the real hub. |
| NX-205 | Unit tests for the status collector | ✅ Done | `tests/laptop_agent/test_agent_collector.py`: 12 tests. 60 new tests today, 77 in total. |

### Verified today

- `pytest`: 77 passed in about 7 s. `ruff check` and `ruff format --check`: clean.
- **End to end on the Legion**, with `run_hub.ps1`, `run_agent.ps1` and a throwaway secret:
  - the first report arrived 2.0 s after the agent started;
  - then one report every 4.96–5.00 s;
  - the hub was killed and kept down for 19 s; the agent kept trying and reported again 0.7 s
    after the hub came back;
  - the agent was killed, and the hub showed it offline 0.2 s later.
- **Security checks in the same run:**
  - `GET /devices` without a token: 401;
  - the Yoga's name with the Legion's token: refused (HTTP 403, the agent stops with exit code 1);
  - no token: the agent does not start (exit code 2) and says how to pair;
  - **no secret or token in any log file**, with both programs at DEBUG level.
- **Yoga setup rehearsed:** a fresh environment with only `requirements-agent.txt` (5 packages,
  36 MB, no FastAPI) ran the agent, and `show_devices.py` showed its status.

### Bugs found and fixed today

- **The first report always said CPU 0%.** psutil remembers its last CPU reading *per thread*,
  and the agent reads on a worker thread. The collector now measures CPU between its own
  readings. A test reads from a worker thread to catch this.
- **The token would have appeared in DEBUG logs.** The websockets library logs every handshake
  header at DEBUG level. The agent now keeps that library at INFO. A test shows the leak
  without the fix and checks that it is gone with it.
- **Reports drifted to every 5.4 s** (0.4 s of reading, then a 5 s pause). Now it is 5 s from
  the start of one reading to the start of the next.

### Definition of done

- [x] The agent reads battery, CPU, RAM, uptime and the running processes on Windows
- [x] The hub receives a status report every 5 s from a paired agent
- [x] The agent survives the hub going away and reconnects by itself
- [x] Unit tests for the collector pass
- [ ] The agent runs on the Yoga over Tailscale: needs Tailscale (NX-104) and the GitHub repo (NX-101)
- [x] `docs/progress.md` updated

### Running on the Legion

- `.env` created from `.env.example` with a random `PAIRING_SECRET` (never printed), and the
  Legion paired as `legion`. Git ignores `.env`.
- The hub, the agent and `show_devices.py --watch` run in three terminal tabs; the live view
  redraws every 5 s. The hub listens on `127.0.0.1` only for now. Once Tailscale and the
  firewall rule are in place, start it with plain `.\scripts\run_hub.ps1` so the Yoga and the
  phone can reach it.

### Blocked / waiting on the owner

- Still open from Day 1: **Tailscale** on all three devices (NX-104) and the **GitHub repo**
  (NX-101). The Yoga needs both before it can run the agent.

### Measurements

| Metric | Value |
|--------|-------|
| One status reading | about 0.44 s. Windows refuses direct access to 151 of ~265 processes, and psutil reads each of those through a slower fallback (~3 ms each) |
| Report size | 1,446 bytes of JSON with 15 processes |
| Agent cost | 8.4% of one core = 0.53% of the 16-core CPU; 39 MB of RAM |
| Hub start-up | 1.7 s |
| Reconnect after the hub came back | 0.7 s (worst case: the current wait, at most 30 s) |

### Notes

- The hub keeps only the latest report of each device, in memory, until the database (Day 3).
- Do not start uvicorn with `--log-level debug` where logs are kept or shared: it prints the
  handshake headers, tokens included (ADR-004). `run_hub.ps1` does not do this.
- Ideas for later: send the process list less often to cut the agent's CPU use (ADR-003), and
  a log filter that hides tokens, in the Day 9 security pass.

### Next: Day 3

Hub backend: keep devices, their status history and the audit log in SQLite instead of memory.

---

## Day 3 (2026-12-20): Hub backend

Sprint 1 · Device hub · budget 6 h

### Tickets

| Ticket | Title | Status | Notes |
|--------|-------|--------|-------|
| NX-301 | SQLite schema: devices, status, actions_log | ✅ Done | `hub/database.py` (SQLModel tables) and `hub/devices/store.py` (every read and write). Reports older than 24 h are deleted. ADR-006. |
| NX-302 | REST endpoints: register device, latest status | ✅ Done | `hub/devices/api.py`: `POST /devices`, `GET /devices`, `GET /devices/{id}`, `GET /devices/{id}/status`, `GET /devices/{id}/history`, `DELETE /devices/{id}`, `GET /actions`. |
| NX-303 | WebSocket that pushes live status to clients | ✅ Done | `hub/devices/live.py`: `/ws/live` sends a snapshot, then every report and every connect or disconnect as it happens. |
| NX-304 | Device pairing token so only your agents can connect | ✅ Done | Random token per device, only its SHA-256 hash stored; kinds `laptop`, `phone`, `app`; `PAIRING_SECRET` is now the owner key. Replaces ADR-004 with ADR-005. The agent did not change. |
| NX-305 | Swagger docs check and error handling | ✅ Done | `/docs` has an Authorize button and lists every error answer; all errors are `{"detail": "..."}`; a bug answers 500 without inner details. |

### Verified today

- `pytest`: **110 passed** (77 on Day 2). New or rewritten: `test_store.py` 9, `test_api.py` 14,
  `test_agent_socket.py` 8, `test_live.py` 6, `test_security.py` 17, `test_pair_device.py` 4,
  `test_show_devices.py` 7. `ruff check` and `ruff format --check`: clean.
- **End to end on the Legion** (real hub, real agent, the real database in `data/nexus.db`):
  - hub up in 1.9 s; first report stored 1.7 s after the agent started;
  - `/ws/live` sent a snapshot (`legion` online), then a status update every 4.99 s;
  - REST: latest status, history newest first, `/docs` 200;
  - refused: `GET /devices` without a token (401), an agent with a wrong token (403), `/ws/live`
    without a token (403); an `app` device may read `/devices` but not the audit log (403);
  - a removed device's token stopped working at once (401);
  - the hub was restarted: the history was still there, and the agent was back online in 2.3 s;
  - the audit log showed every pairing, removal, connection and refusal;
  - **no secret or token in any log**; the database is 32 KB and git ignores it.
- The Legion was paired again with a new random token (the Day 2 HMAC token no longer works).

### Bugs found and fixed today

- **The SQLite path was written percent-encoded on Windows** (`C%3A%5C...`). SQLAlchemy read it
  back correctly, but it was unreadable in logs. The path is now written by hand.
- A test wrongly expected old reports to be left for a manual clean-up; the hub already deletes
  them while saving. The test now checks that.

### Definition of done

- [x] SQLite tables for devices, status and the audit log
- [x] REST endpoints to pair a device and read its latest status
- [x] A WebSocket pushes live status to clients
- [x] Only paired devices connect, each with its own token
- [x] Swagger docs complete, with clear errors
- [x] `docs/progress.md` updated

### Blocked / waiting on the owner

- Still open from Day 1: **Tailscale** on all three devices (NX-104) and the **GitHub repo**
  (NX-101). The Yoga needs both before it can run the agent.

### Measurements

| Metric | Value |
|--------|-------|
| Hub start-up (with the database) | 1.9 s |
| First report stored after the agent starts | 1.7 s |
| Live update interval seen by an app | 4.99 s |
| Agent back after a hub restart | 2.3 s |
| Database after the run | 32 KB (rows of ~1.5 KB; about 17,000 per laptop per day, kept 24 h) |

### Notes

- New dependency: `sqlmodel==0.0.51` (brings SQLAlchemy 2.1).
- Tables are created at start-up with `create_all`; a migration tool (Alembic) comes when a table
  first has to change.
- If the hub is killed hard, the agent's "disconnected" line is missing from the audit log.

### Next: Day 4

Task manager and remote actions: the hub sends commands to an agent (close an app, lock, sleep),
with a confirmation step for risky actions and every action in the audit log.

---

## Day 4 (2026-12-20): Task manager and remote actions

Sprint 1 · Device hub · budget 5.5 h

### Tickets

| Ticket | Title | Status | Notes |
|--------|-------|--------|-------|
| NX-401 | Endpoint: list processes for a device | ✅ Done | `GET /devices/{id}/processes?sort=cpu|memory|name&limit=`: the hub asks the agent live over its WebSocket (`hub/devices/commands.py`). |
| NX-402 | Kill process and open app actions in the agent | ✅ Done | `agents/windows/actions.py`. Kill checks the PID still has the expected name; open uses only the laptop's `AGENT_APPS`. |
| NX-403 | Confirmation step required for risky actions | ✅ Done | `POST /devices/{id}/actions` answers 202 + action id for `kill_process`; `POST /actions/{id}/confirm` or `/cancel`, same caller only, within 60 s. ADR-007. |
| NX-404 | Write every action to the audit log | ✅ Done | requested, refused, cancelled, expired, done/failed; also pushed to `/ws/live` as `{"type":"action"}`. |
| NX-405 | Install agent on the Yoga as a startup service | 🟡 Script ready, Yoga install waits | `scripts/setup/install_agent_task.ps1` (Task Scheduler at logon; `-DryRun` checked on the Legion). Installing on the Yoga needs the Yoga, Tailscale (NX-104) and the repo copied (NX-101). |

### Verified today

- `pytest`: **141 passed** (110 on Day 3). New: `test_remote_actions.py` 16,
  `test_agent_actions.py` 13 (they close a real test process), and 2 more in
  `test_agent_connection.py`. `ruff`: clean.
- **End to end on the Legion** (real hub, real agent):
  - process list: 267 processes in 0.5 s, sortable by CPU, memory or name;
  - closing a test process: 202 `needs_confirmation`, then confirm, then `Closed python.exe` in 5 ms;
  - wrong name for a PID: refused ("PID ... is now python.exe, not notepad.exe");
  - `System` and `MemCompression`: refused with 403; no token: 401;
  - `open_app cmd`: refused (not in `AGENT_APPS`); `open_app calculator` opened Calculator,
    which was then closed through the same confirm flow;
  - every step was in the audit log; no secret in any log; no errors.

### Bugs found and fixed today

- A Day 3 test was flaky: when a socket closed, the hub's last audit write ("agent.disconnected")
  could be cancelled along with the handler. The write is now shielded from cancellation.
- Windows 11 names the memory-compression process `MemCompression`; added to the protected list.

### Blocked / waiting on the owner

- **NX-405 on the Yoga**, which needs NX-101 (GitHub repo) and NX-104 (Tailscale) first.
  Checklist: [agents/windows/README.md](../agents/windows/README.md#on-the-yoga-by-hand-checklist).
- The startup task was **not** registered on the Legion (it changes Windows settings, so it
  waits for the owner's OK).

### Next: Day 5

The Expo phone app (device cards, task manager screen with close-app button, Tailscale on
mobile data, PIN lock) and the Sprint 1 review.

## Day 5 (2026-12-20): Mobile app v1 and Sprint 1 review

Sprint 1 · Device hub · budget 6 h

### Tickets

| Ticket | Title | Status | Notes |
|--------|-------|--------|-------|
| NX-501 | Expo app: device cards with battery, online, CPU | ✅ Done | `mobile/` (Expo SDK 58, TypeScript). Live over `/ws/live` on the phone; polls every 5 s in a browser. |
| NX-502 | Task manager screen with close-app button | ✅ Done | Sort by CPU / memory / name, search by name or PID, Refresh, Close, and Open buttons for the laptop's `AGENT_APPS`. |
| NX-503 | Connect over Tailscale on mobile data | ✅ Done | Tested on the OnePlus 11 with Expo Go: the hub saw the phone's requests from its Tailscale address (100.x) and it opened Calculator and Notepad on the Legion. Checklist: [mobile/README.md](../mobile/README.md#first-setup-on-the-phone-owner-checklist-nx-503). |
| NX-504 | App PIN lock before any control action | ✅ Done | Salted SHA-256, 5 wrong tries = 30 s lock; the PIN sheet is the hub's confirm step for Close. ADR-008. |
| NX-505 | Sprint 1 review: record a 30-second demo clip | ✅ Done | The phone app opening Notepad on the Legion. The clip is not in git: it shows the phone's clipboard with an old device key. |

Hub change: an optional `CORS_ORIGINS` setting (empty by default) so the app can be tried in
a browser on the Legion.

### Verified today

- `pytest`: **143 passed** (2 new CORS tests). `ruff`: clean. Phone app: **24 jest tests**
  pass, `tsc` type check clean, `expo-doctor` 20/20.
- **End to end in a browser on the Legion** (real hub, real agent, a throwaway `web-preview`
  app device, removed afterwards):
  - a wrong token: "The hub did not accept this device id and token";
  - PIN `1111` refused ("Do not repeat one digit");
  - the Legion's card: online, 100 % plugged in, CPU and RAM bars, "last report 1 s ago";
  - task manager: 270 processes; Close on `dwm.exe` refused by the hub before any PIN;
  - Close on a test process: PIN sheet, a wrong PIN ("4 tries left"), the right PIN, then
    "Closed python.exe (PID 10264)" and the list refreshed without it;
  - audit log: `action.refused` (dwm.exe), `action.requested`, `action.kill_process` ok (confirmed).

### Bugs found and fixed today

- In a browser every request failed with "Cannot reach the hub": the app called `fetch`
  stored on an object, which browsers refuse ("Illegal invocation"). It now calls it through a
  small wrapper; a jest test copies the browser's rule.
- There was no visible way to reload the process list in a browser; added a Refresh button.

### Sprint 1 review (Days 1–5)

- **Done:** hub (REST + WebSockets + SQLite + audit), Windows agent (status, processes,
  close/open, startup task script), pairing tokens, confirmation step, phone app v1, all AI
  models installed and measured. 143 Python tests + 24 app tests.
- **On the real phone (afternoon):** Tailscale installed on the Legion (named `nova` in
  Tailscale; the phone is `oneplus-11`), a firewall rule for ports 8000 and 8081 from Tailscale
  only, `phone-app` paired, the app loaded in Expo Go from `exp://<legion-tailscale-ip>:8081`.
  The phone opened Calculator and Notepad on the Legion; demo clip recorded.
- **Still open, all by hand:** NX-101 (GitHub push), NX-104 (Tailscale on the Yoga; the Legion
  and the phone are done), NX-405 (agent on the Yoga).
- **Learned:** test the real flow early; both Day 4 and Day 5 found bugs that unit tests alone
  missed (a cancelled audit write, the browser `fetch` rule).

### Next: Day 6

Sprint 2 starts: the Android agent (the phone reports its own battery and storage).

## Day 6 (2026-12-20): Android phone agent (Sprint 2 starts)

Goal: the phone reports itself and can be found when lost.

| Ticket | Title | Status | Notes |
|---|---|---|---|
| NX-601 | Phone battery and charging status to hub | ✅ Done | Tested on the OnePlus: 90 %, "on battery", reported every minute and when the charger changes. |
| NX-602 | Location to hub, shown on a map in the app | ✅ Done | Shared within 13 m; OpenStreetMap map with a pin and "Open in Maps". |
| NX-603 | Ring my phone: loud sound on command from a laptop | ✅ Done | Rung from the app on the Legion (PIN first); the owner heard it and Stop worked. |
| NX-604 | Background updates when the app is closed | ✅ Done | Our own Android build (local, Android Studio + JDK 17). With the app closed, the phone sent a report by itself (`POST /agent/report`, marked background; battery, no location by design). |

**Hub:** device kind `phone` (reports + controls), `PhoneReport` and the `phone_status` table,
`GET /me`, `POST /agent/report`, the `ring_phone` action, and kind checks for every action
(ADR-009). **App:** `src/phoneAgent.ts` (socket, reports, ring), `src/ringer.ts`,
`src/phoneStatus.ts`, `src/PhoneCard.tsx`, `src/PlaceMap.tsx` (+ `.web.tsx`),
`src/background.ts`, a full-screen "Stop ringing" screen.

### Verified today

- `pytest`: **159 passed** (16 new). `ruff` clean. App: **37 jest tests**, `tsc` clean,
  `expo-doctor` 20/20, the Android bundle builds (658 modules, ring sound included).
- In a browser on the Legion with a pretend phone script: battery, map with pin, Ring refused
  with a wrong PIN, then "Ringing for 30 s"; audit line `action.ring_phone` ok.
- **On the real phone (Expo Go, over Tailscale):** paired as `phone` (kind phone) by the owner,
  location allowed; the hub got reports (OnePlus, Android 16, 90 %, place within 13 m); the
  Legion rang it and Stop worked.
- **Our own app (NX-604):** release APK built on the Legion, installed over USB, paired as
  `phone` again (new token, by the owner). Reports arrive; with the app closed for 20 minutes the
  background task sent its own report at 22:46.

### Bugs found and fixed today

- The background modules load Android native parts on import, which Expo Go may lack: the app
  could crash at start. They now load only in our own build; a test fakes the missing modules
  (it fails on the old code).
- On the phone, the hub address was typed into Expo Go's URL box (port 8000 instead of the app
  server's 8081). Not a code bug; the checklist now says which address goes where.
- **The release app closed at once on start.** The crash log (`adb logcat -b crash`, over USB)
  showed R8, the release code shrinker, had removed WorkManager's database class. Keep rules in
  `app.json` fixed it.
- **The build hung twice** on Gradle's own downloads (NDK, then CMake: 0 bytes for hours). We
  downloaded both zips from Google directly, checked their SHA-1, and unpacked them by hand.

### Blocked

- Nothing for Day 6. Known gap: the map in the release app shows white (the map site answers
  normally; the web view is the suspect). It is fixed together with the new UI.

### Next

1. **The owner's new app UI** (glass design, five themes, Home / Assistant / Basket / Life /
   More tabs, built on demo data): becomes `mobile/`, wired to the real hub where the hub already
   has the feature; screens for later days stay on demo data. Google Maps is swapped for our
   OpenStreetMap map (no API key).
2. **Day 7:** MCP and the brain: the small LLM on Ollama calls tools on the hub.

## Day 6 evening (2026-12-20): the owner's new app UI (branch `feat/new-ui`)

The owner designed his own app UI (glass design, five themes, Home / Assistant / Basket / Life /
More). It is now `mobile/`, with our tested hub parts underneath (ADR-010):

- **Real hub:** devices, task manager, close app (PIN + hub confirmation), open app, Find my phone
  (map + Ring), the phone agent and the background report.
- **Demo data, labelled "Demo data · real on Day N":** Assistant, Basket, Life, Reports, Activity.
  Lock, Shut down and Scenes say they come in a later version.
- **Map:** OpenStreetMap in a web view instead of Google Maps (no API key).
- **Pairing:** hub address + device id + token, checked with `GET /me`.
- **Privacy kept:** "while using the app" location only (the design asked for "all the time").

### Verified tonight

- Typecheck clean; 32 jest tests pass (new: `hubAdapter.test.ts`).
- New APK built (96 MB) and installed over USB; it opens with no crash.
- Phone paired with the new app: hub log shows `GET /me`, `/ws/live` and the phone agent on
  `/ws/agent` from the phone.

### Bugs found and fixed tonight

- **Build failed: paths longer than 260 characters** (react-native-worklets, gesture handler).
  Fixed by building from a short copy (`C:\nx\mobile`) with CMake 3.31.6 (Ninja 1.12, long-path
  aware). A `subst` drive letter did not help: Node resolves the real path.
- **Image-picker plugin blocked the microphone** (`microphonePermission: false` removed
  RECORD_AUDIO) that the assistant's hold-to-talk needs. Removed that line.
- **OnePlus refused the USB install** (`INSTALL_FAILED_VERIFICATION_FAILURE`) until the owner tapped
  Install on the phone.

### Not checked yet (tomorrow)

- On the phone: real laptops on Home, the map in Find my phone (no longer white?), Ring, and
  closing an app with the PIN.
- 8 ESLint errors remain in two of the owner's files (voice recorder, reminders); not touched.
- Then: ADR-010, `docs/project-context.md`, merge `feat/new-ui` into `main`, and Day 7.

## Day 6 wrap-up (2026-12-22): new UI tested on the real hub (branch `feat/new-ui`)

### Verified

- `pytest`: 159 passed. App: **33 jest tests**. `ruff`, `tsc` and ESLint are all clean.
- **In a browser on the Legion**, with the real hub and agent and two throwaway devices (removed
  afterwards):
  - pairing, choosing a PIN, live cards on Home;
  - task manager: search by PID; a wrong PIN refused ("4 tries left"), then the right PIN closed a
    test process; Cancel left a second one running;
  - `dwm.exe` refused by the hub; Lock says it is not in Nexus yet;
  - Find my phone: map with the pin in the centre, and Ring reached a pretend phone;
  - hold-to-talk records, counts the time and sends (generated tone, demo assistant).

### Bugs found and fixed

- **The confirm sheet did not say what it would close.** It showed the hub's "Confirm within 60 s
  to run it" instead of the action. The unit test missed it because its sample answer had an empty
  message; the sample now copies the real hub.
- **Every online phone was called "This phone".** Now only the phone the app is paired as.
- **8 ESLint errors:** the voice recorder now reads the microphone on its own timer instead of
  setting state inside an effect. One was a false alarm (`AndroidImportance` exists) and is
  silenced on that line only.
- `mobile/scripts/render-logo.py` cleaned up for `ruff`; it still draws identical images.

### Still open

- **On the real phone:** only the owner can type the PIN, so closing an app is tested there up to
  the confirm sheet (the PIN step passed in the browser).
- Cosmetic: the map's rounded corner cuts off part of the "+" button; the PID is cut off in the
  task manager's rows.
- **Owner's choice:** should Open app and Ring ask for the PIN again? The new design skips it
  (ADR-010).
- Still by hand: GitHub (NX-101), Tailscale on the Yoga (NX-104), agent on the Yoga (NX-405).

## Day 6 on the real phone (2026-12-22, OnePlus 11R)

### Found and fixed

- **The task manager froze the whole phone** (NX-502). It drew all ~315 processes at once, each
  with a live-blurred Close button, inside one very tall blurred card. The phone stopped answering
  and needed a restart. Android saved no crash report, so the cause is our reading of the code and
  the fix, not a trace. Now: the first 30 rows, no live blur in the list, and search still covers
  every process. Measured while scrolling for 30 s: 2,272 frames, 1% slow, about 170 MB.
- **A phone without a location could not be rung** (NX-603): Ring sat inside the map view. It now
  always shows.
- **Demo activity had no label** on More, so "Closed Spotify" looked real. Labelled, and a test
  now fails if a screen shows demo data without the label.

### Verified on the phone

- Pairing survives updates; Home is live; the map draws (it was white in the first build).
- Ring plays and **Stop ringing** stops it (one of two taps did not register; not explained).
- Open app starts Notepad on the Legion; Close asks "Close Notepad.exe (PID 12532) on legion?".
- App tests: 44 pass.

### Lesson

A long list must draw only what is near the screen, and a live blur costs GPU time on every frame.
The browser on the laptop hid both, so heavy screens are now tried on the real phone first.

## Day 7 (2026-12-22): MCP and the brain

Sprint 2 · Brain and voice · "The local LLM understands a request and calls the right tool."

| Ticket | Title | Status | Notes |
|--------|-------|--------|-------|
| NX-701 | Device MCP server: get_status, list_processes, open_app, close_app | ✅ Done | `mcp_servers/device/`. Runs inside the hub, in memory, with the rights of whoever asks (ADR-011). `close_app` only proposes. |
| NX-702 | Brain as MCP client with Ollama tool calling | ✅ Done | `hub/brain/`, `POST /assistant/message`. The hub writes the reply after an action, from what really happened. |
| NX-703 | Text command box in the app | ✅ Done | The Assistant tab asks the real hub, shows which tool was used, and a card with Confirm when something waits for the PIN. |
| NX-704 | System prompt and tool descriptions tuned | ✅ Done | Tuned against a test set instead of by feeling: 31 of 38 right with the first prompt, 57 of 62 with the tuned one, 62 of 62 with a few rules. |

### Verified on the phone

- "Open Notepad on Legion" opened it. "Close Notepad" showed the card "Needs your PIN"; cancelled there,
  because only the owner may type the PIN.

### Which model?

The owner asked for the most efficient one. `qwen2.5:3b` stays (2.2 GB on the GPU, 0.3 s per answer).
`qwen3:4b` always thinks first and did not finish the test in three minutes. Two newer ones are worth a
try ([models.md](guides/models.md#is-there-a-better-brain-2026-12-22), ADR-012).

## Day 8 (2026-12-22): Voice pipeline

"Talk to Nexus and hear it answer."

| Ticket | Title | Status | Notes |
|--------|-------|--------|-------|
| NX-801 | Push-to-talk in the app | ✅ Done | Hold the mic, talk, let go. |
| NX-802 | faster-whisper on the hub | ✅ Done | `small`, int8, on the CPU. It gets a list of our names, else "Legion" becomes "region". |
| NX-803 | Piper, audio back to the phone | ✅ Done | The answer is kept in memory for ten minutes, only for the device that asked. Long answers are cut to about 14 s; the screen shows all of it. |
| NX-804 | Measure voice-to-action latency | ✅ Done | `scripts/evaluate/measure_voice.py`: **3.3 s** in the middle, 4.4 s at worst: hear 2.0, think 1.1, speak 0.1 ([evaluation.md](results/evaluation.md)). |
| NX-805 | Wake word on the Legion | 🟡 Built, not tried with a real microphone | `agents/wake/`, off until started. With recordings: 4 of 4 woke it, no false alarm. The phrase is "Hey Jarvis" for now. |

### Bugs found and fixed

- **The upload failed on the phone only.** Expo's `fetch` does not accept a file in a form. The app now
  sends the sound itself as the body.
- **A list of apps took 23 s to read aloud.** Hence the limit.
- Whisper cannot use the GPU here (an NVIDIA library is missing). It stays on the CPU (ADR-013).

## Day 9 (2026-12-22): Scenes, Spotify and security pass

| Ticket | Title | Status | Notes |
|--------|-------|--------|-------|
| NX-901 | Scene "I'm home" opens work apps and music | ✅ Done | One tap on Home, or say it. Tried for real: VS Code, Chrome and Spotify opened in about a second. Scenes are a line in `.env` (ADR-014). |
| NX-902 | Spotify: play, pause, search a song | 🟡 Built and tested with a pretend Spotify | Needs the owner's free Spotify developer app and Premium: `scripts\setup\spotify_login.py` shows the steps (ADR-015). Until then "I'm home" opens Spotify's page. |
| NX-903 | Security review | ✅ Done | Seven findings fixed, limits written down: [security.md](design/security.md). |
| NX-904 | Rate limit and input validation on all endpoints | ✅ Done | `hub/security/guard.py`; request sizes; unknown fields refused. A test walks through every route. |

### The most important finding

Windows had two rules that let any program with the name `python.exe` be reached from the home network, so
our careful "Tailscale only" rule did nothing. The hub now checks the address itself.

### Bugs found and fixed

- **A test failed about once in 20 runs** (`test_a_phone_reports_battery_and_location_live`). The live feed
  waited for something before it signed off, so a cancelled connection stayed in the list. 70 runs
  without a failure since.
- **Activity in the app was demo data.** It shows the real audit log now.

## Day 10 (2026-12-22): Evaluation and Sprint 2 review

| Ticket | Title | Status | Notes |
|--------|-------|--------|-------|
| NX-1001 | 50 test commands with expected tool calls | ✅ Done | 126 in [data/eval/assistant.json](../data/eval/assistant.json). |
| NX-1002 | Run them; record accuracy and latency | ✅ Done | **22 of 24** on questions it had never seen; 126 of 126 after the fixes; 0.30 s per answer. |
| NX-1003 | Fix the top 5 failures | ✅ Done | The five worst and three smaller ones, each with a test ([evaluation.md](results/evaluation.md)). |
| NX-1004 | Sprint 2 demo clip | ✅ Done | [demo/sprint2.mp4](demo/sprint2.mp4), 59 s. The phone was not connected, so it shows the browser version of the app with the real hub; the question is a computer voice. It was recorded while VS Code and Chrome were starting, so the spoken answer takes longer than usual. |

### Verified

- `pytest`: 284 passed. App: 63 jest tests. `ruff`, `tsc` and ESLint are clean.
- On the phone: Home shows the hub's scene; Activity shows the real log; a spoken question ("Is Notepad
  running on my laptop?") was heard word for word.

### Bugs found by using it, not by testing it

- "Hello Nexus" was answered with "I'm Qwen, created by Alibaba Cloud".
- "Is Notepad running?" "No", although it was.
- The test set said 98 of 98 at that time. It asks about both now.
- **Charging was often wrong** (17 of 48): "running on battery power" with the charger in. Found while rehearsing
  the demo, when the set said 110 of 110. Fixed with clearer words and a check ([evaluation.md](results/evaluation.md)).

### Sprint 2 review

**Goal:** talk to Nexus on the phone, and it does the right thing on the laptop. **Reached:** "I'm home",
"How is my Legion doing?", "Open the calculator" and "Close the calculator" (with the PIN) work by voice,
in about 3 seconds, with no cloud AI.

**What went well:** measuring first. Every change to the prompt and the rules had a number, and a bigger
model was never needed.

**What to do better:** try things on the real phone and hub earlier. The worst mistakes were found there.

### Still open (only the owner can do these)

- **Install the last build:** plug the phone in. Then check "I'm home" and the long tool lines on it.
- **Spotify (NX-902):** make the developer app, put its Client ID in `.env`, run `scripts\setup\spotify_login.py`.
- **The two `python.exe` firewall rules:** the command is in [security.md](design/security.md#known-limits).
- **Where the project lives:** it is inside OneDrive, so `.env` and the database go to Microsoft's cloud.
- **Try with your own voice:** the mic in the app, the wake word (`python -m agents.wake`), and closing an app
  with the PIN.
- From before: GitHub (NX-101), Tailscale on the Yoga (NX-104), the agent on the Yoga (NX-405).

**Next:** Sprint 3, Day 11: the basket and notes search.

## Sprint 3 plan (from the owner's board, 2026-12-22)

| Day | Tickets |
|-----|---------|
| 11 Basket and notes memory | NX-1101 basket upload with a type tag (P0) · NX-1102 notes MCP server: save_note, search_notes (P0) · NX-1103 ChromaDB note search, RAG (P0) · NX-1104 voice note saved as text (P1) |
| 12 Routines and check-ins | NX-1201 routine screen: add, edit, delete with times (P0) · NX-1202 local notifications for each routine (P0) · NX-1203 yes/no check-ins saved to the hub (P0) · NX-1204 geofence: log leaving home and reaching college (P1) |
| 13 Vision, OCR and nightly batch | NX-1301 receipt server: PaddleOCR, then the LLM to JSON (amount, merchant, date) (P0) · NX-1302 vision server: meal photo to foods and portions (P0) · NX-1303 calorie range from an Indian nutrition table (P1) · NX-1304 nightly batch: load each model once, process the basket, unload (P0) · NX-1305 record peak VRAM and load times (P1) |
| 14 Reports and final evaluation | NX-1401 daily summary by the brain (P0) · NX-1402 weekly report: sleep, meals, gym, spending (P1) · NX-1403 evaluate 20 receipts: % of fields right (P0) · NX-1404 evaluate 20 meal photos: calorie error (P1) |

## Day 11 (2026-12-23): Basket and notes memory (branch `feat/life-tracker`)

| Ticket | Title | Status | Notes |
|--------|-------|--------|-------|
| NX-1101 | Basket: upload a photo or receipt to a queue with a type tag | ✅ Done | `POST /basket/photo?kind=meal` or `receipt`. Photos wait as "pending"; Day 13 reads them. |
| NX-1102 | Notes MCP server: `save_note`, `search_notes` | ✅ Done | The assistant offers them only when the question is about notes. |
| NX-1103 | ChromaDB embeddings for note search (RAG) | ✅ Done | Right note first for **12 of 12** questions; about 0.3 s per search ([evaluation.md](results/evaluation.md)). |
| NX-1104 | Voice note: speak a diary entry, saved as text | ✅ Done | Tap, talk (up to 2 minutes), tap. Five seconds of speech take 2.5 s. |

### Verified

- `pytest`: 332 passed. App: 69 jest tests. `ruff`, `tsc` and ESLint are clean. Assistant: 142 of 142.
- With the real models on a second hub with throwaway data: photo, notes, voice note, search, and questions like
  "Did I write down who paid for lunch?" (0.6 s). Brain and note search together use 3.4 of 6 GB on the GPU.
- In the browser version of the app: upload a receipt, see its photo, speak a note, search for it.
- **Not yet on the phone:** it is not connected. The new build is ready to install.

### Bugs found and fixed

- **A question could write a note.** "Which gift did I write down for mom?" saved a made-up note. A question never
  gets the `save_note` tool now.
- **"Remember my locker is number 12"** got "cannot do that yet". When the sentence already says what to
  write, the hub saves it itself, word for word, without the model.
- ChromaDB brought a newer PyYAML than PaddleOCR accepts. Both fit with an older `kubernetes` package (ChromaDB
  needs it, we do not); it is fixed in `requirements-ai.txt`.

### Known limits

- Names are hard to hear: "Ravi" became "Revy". Tap the note to correct it.
- A note or photo can be corrected, not deleted yet. *(Day 15: it can.)*
- Notes and photos are in the project folder, which OneDrive copies to Microsoft's cloud ([security.md](design/security.md)).

**Next:** Day 12, routines and check-ins.

## Day 12 (2026-12-23): Routines and check-ins

| Ticket | Title | Status | Notes |
|--------|-------|--------|-------|
| NX-1201 | Routine screen: add, edit, delete with times | ✅ Done | Life tab. Saved on the hub, so the reports can use them. |
| NX-1202 | Local notification for each routine | ✅ Done | The phone rings by itself, without the hub, with Done and Skip. Tried on the phone on launch day. |
| NX-1203 | Yes/no check-ins saved to the hub | ✅ Done | One answer per routine and day; it can be changed. |
| NX-1204 | Geofence: log leaving home and reaching college | ✅ Built | Off until you turn it on in Life. The places stay on the phone. **To try on the phone.** |

- **Bug found on review:** Android forgets the two circles after a phone restart, and the code that starts them
  again was never called. Fixed and tested. Unpairing now stops the watching too.

## Day 13 (2026-12-23): Vision, OCR and nightly batch

| Ticket | Title | Status | Notes |
|--------|-------|--------|-------|
| NX-1301 | Receipt server: PaddleOCR, then the LLM to JSON | ✅ Done | Amount, date, shop and category. |
| NX-1302 | Vision server: meal photo to foods and portions | ✅ Done | Finds about two thirds of the foods on real photos (see NX-1404). 2 s for each photo. |
| NX-1303 | Calorie range from an Indian nutrition table | ✅ Done | 101 foods. The values are approximate ([data/README.md](../data/README.md)). |
| NX-1304 | Nightly batch: load each model once, process, unload | ✅ Done | At 02:00, or **Read now** in the Basket tab. |
| NX-1305 | Record peak VRAM and load times | ✅ Done | In the table `batch_runs`; numbers in [evaluation.md](results/evaluation.md). |

## Day 14 (2026-12-23): Reports and final evaluation

| Ticket | Title | Status | Notes |
|--------|-------|--------|-------|
| NX-1401 | Daily summary by the brain | ✅ Done | The hub counts, the brain only writes the sentence, and the hub checks it. |
| NX-1402 | Weekly report: sleep, meals, gym, spending | ✅ Done | Sleep is typed in (Life → Sleep last night). |
| NX-1403 | Evaluate 20 receipts: % of fields right | ✅ Done | **77 of 80 fields (96%)**, on receipts we made ourselves. |
| NX-1404 | Evaluate 20 meal photos: calorie error | ✅ Done | On the 10 test photos: **64% of foods found, calories 27% off on average**, 20% in the middle ([evaluation.md](results/evaluation.md#meals-nx-1404-the-weakest-part)). |

### Verified (Days 12 to 14)

- `pytest`: 420 passed. App: 80 jest tests. `ruff`, `tsc` and ESLint are clean.
- In the browser version, on a test hub: add a routine, answer a check-in, type in sleep, read the weekly report,
  and "Read now" turned a receipt photo into "Paradise Family Restaurant, ₹881".
- The whole test suite takes 26 s instead of 139 s: every test loaded the https certificates (0.3 s each time) for
  a connection to the own computer that never uses https.
- The "Demo data" labels are gone: every screen shows real data now.
- **Bug found by the meal photos:** eight slices of tomato were counted as eight servings, about 1,900 kcal. Fixed and
  tested.
- **Better meal model:** `qwen3-vl:4b-instruct` instead of `qwen2.5vl:3b`, which is deleted (ADR-022). The batch now reaches 5.4 of 6 GB.
- **Not yet on the phone:** reminders, the home and college log, and photos from the camera.

**Next:** try it on the phone, then Day 15 (launch).

## Day 15 (2026-12-23): Launch, version 1.0.0

There was no board for this day, so there are no ticket numbers.

| What | Status | Notes |
|------|--------|-------|
| Delete a note or photo | ✅ Done | In the app, with "Are you sure?". The file and the search entry go too. |
| Add and ask about routines by voice | ✅ Done | New `routine` MCP server (ADR-023). |
| Start the hub at sign-in | ✅ Script ready | `scripts/setup/install_hub_task.ps1`. Only the dry run was tried; **the owner installs it**. |
| Docker files | 🟡 Written, not tried | Docker is not installed here (ADR-024). |
| README, demo script, picture of the app | ✅ Done | [demo-script.md](launch/demo-script.md) |
| Android app 1.0.0 | ✅ Built | **Not on the phone yet**: it was not connected. |

### Verified (Day 15)

- `pytest`: 455 passed. App: 81 jest tests. `ruff`, `tsc` and ESLint are clean.
- The assistant: 162 of 162 questions.
- In the browser version, on a test hub: add a routine by typing it, ask about it, read a receipt, delete it. The photo's
  file and its row in the database were gone.
- The hub without a window starts, answers and writes its log.

### Bugs found by using the app

- **"Did I drink water today?" got "cannot do that yet".** The model took it for food. The hub answers these itself now.
- **A routine called "Gym" would have hidden the music tools** for "Play some gym music". Fixed and tested.
- "Keep it" and "Delete" were half below the edge of the sheet. The sheet scrolls to them now.

### Left for the owner

The list is in [project-context.md](project-context.md), section 12.

## Launch day (2026-12-27): new look, easy pairing, launch pack

| Ticket | Title | Status | Notes |
|--------|-------|--------|-------|
| NX-1501 | docker-compose for hub and MCP servers | 🟡 Written, not tried | From Day 15. The image was never built: Docker is not installed here (ADR-024). |
| NX-1502 | README: setup guide, architecture diagram, results | ✅ Done | With the new look and the QR pairing. |
| NX-1503 | Record a 2–3 minute demo video | ✅ Done | [demo/nexus-demo.mp4](demo/nexus-demo.mp4), 2:32. The browser version of the app, an AI narrator, sample data, the real models. |
| NX-1504 | Resume line, LinkedIn post, college PPT slide | ✅ Written | In [launch/](launch/). **The owner posts it himself.** |
| NX-1505 | Retrospective | ✅ Done | [retrospective.md](results/retrospective.md) |

Also done, without a ticket:

- **New look:** the owner's 3D lion is behind the whole app, with three home screens to choose from (ADR-025).
- **Easy pairing:** scan a QR code once, instead of typing an address and a long token (ADR-026). The owner asked for it, and
  then for a scanner inside the app: it opens the camera, reads the code and connects by itself (`expo-camera`).
- **Bug found:** the hub asked huggingface.co about the Whisper model at each start, so it did not start without internet.
  It loads only local files now.
- **Bug found while recording:** if the sound of an answer did not load, its button said "Stop" forever. The phone's own voice
  reads the answer then.
- **Demo mode looked real:** the owner was in it without knowing, because Home said "Live" over sample data and the way out was far
  down in More. Home now says "Sample data · Connect", and a tap leads to the scanner.
- **The phone got 41 °C warm:** the lion never stopped drawing while the screen was on. Untouched, it now draws half as often after
  7 s, a third after 20 s, and holds still after a minute. A touch or news from the hub wakes it. Counted in a browser: 144, 72, 48,
  then 0 drawings per second. On the phone: 20, then 0. The phone was still 43 °C (on the charger) two minutes
  later, so whether it stays cooler is not measured yet.
- **Bug found on the phone:** the first build with the scanner crashed at the start (`Cannot find native module 'ExpoCamera'`). The
  script that copies the app to the build folder skipped every folder called `android`, also the one inside the new package. All
  tests had passed: only opening it on the real phone showed it.
- **Bug found on the phone: reminders rang late.** A reminder for 18:40 rang at 18:41:40, and Android was allowed to delay the
  others by up to an hour, to save battery. Reminders are set as alarm-clock alarms now (`delivery: 'alarmClock'`), which Android does
  not move: the next one, for 18:50, rang at 18:50:01. The price is a small alarm icon in the phone's top bar.
- **Bug found on the phone: the keyboard hid "Save note" and "Add routine".** Android 15 and later draw the keyboard over the app, so the sheet
  has to make room itself. It gets shorter now, stays above the keyboard and below the clock, and its content scrolls.
- **The hub and the laptop agent start by themselves** on the Legion at every sign-in, without a window (both install scripts were run).
- **Bug found by crashing the hub on purpose:** Windows did not bring it back. Task Scheduler's "restart if the task fails" only helps when a
  program cannot be started. A second trigger looks every minute now: hub and agent were back after 57 and 59 s.
- **Bug found by the same test:** if Nexus was opened while the hub was away, the phone asked once and then did not report its battery, or
  ring, until the app was opened again. It keeps asking now, after 1, 2, 4 ... up to 30 s. On the phone: back 9 s after the hub started.

### Verified

- `pytest`: 465 passed. App: 108 jest tests. `ruff`, `tsc` and ESLint are clean.
- The QR picture is read back by OpenCV before it is shown, and again from a picture of the page.
- **On the phone (OnePlus 11R):** the app opens without a crash, the lion draws well, and the scanner's camera opens by itself. The
  phone is paired and Home shows the real laptop, live: it reaches the hub over Tailscale and swapped a one-time code for its own token (`device.repaired` in the log).
  That code came over the cable, through the app's Connect screen.
- **Also on the phone, with the real hub:** a question about the laptop answered in about 2 seconds; "Open the calculator" opened it, and
  "close the calculator" asked first; Listen read an answer aloud; a note was saved, found again by its meaning and deleted; a reminder rang and
  its Done button reached the hub (NX-1202); "Remind me to drink water every day at 8 PM" made the routine and the phone's alarms; Weekly report, laptop screen and activity opened without an error.
- **Voice on the phone:** the laptop's speaker asked "How is my laptop battery?" while the mic button was held. Whisper heard "better"
  instead of "battery", the answer was still right, and it was read aloud. Hearing took 4.5 s, thinking 1.1 s, speaking 1.8 s.
- **Photos from the phone's gallery:** a sample meal was read in 7 s (all three foods right) and a sample receipt in 50 s (shop, amount, date
  and category right). Both come from our own test sets, so this shows that the way from the phone works, not a new accuracy number.
- **QR pairing with the real camera:** the phone was unpaired, the owner pointed it at the code on the laptop's screen, and it connected by
  itself (`device.repaired` at 19:37, seconds after the code appeared).
- **Fixed while filming (mobile):** after saving a photo, the sheet stayed open with a spinner until the model had written the daily summary.
  Now the app waits only for the quick lists; reports and note searches refresh on their own (`lib/hooks/refresh.ts`, with a test).
- **New film and README (NX-1502, NX-1503):** the film (2:32, narrated) explains what Nexus is, shows every feature in the real app, and how to run
  it on your own computer and phone. The README has moving previews of the app, things to say, and three steps to run it; the technical parts fold out.
- **A more natural narrator (NX-1503):** the owner found the film's voice robotic. Kokoro-82M speaks it now, on the laptop's processor. Whisper
  heard all 23 lines of that version right; with Piper it got 4 wrong. A new part shows the setup with an AI helper, and the speed without a graphics card. The app itself still answers with Piper.
- **Files sorted into folders by topic (ADR-027):** `hub/devices`, `hub/security`, and tests, scripts and docs in groups. 76 files moved, no change in
  what the code does. The README has a map of the folders.
- **Easy to set up (ADR-028, NX-1502):** `Set up Nexus.cmd` does everything in one go, and `AGENTS.md` lets Codex or Claude Code do it from one sentence.
  The secret key and the token go straight into `.env` and are never shown.
- **Measured without a graphics card:** a spoken question takes 5.3 s instead of 2.3 s, and all test answers stay right; a meal photo takes 47 s
  instead of 2 s. `scripts/evaluate/benchmark.py` tests any computer, [guides/computer.md](guides/computer.md) has the table.
- **A new computer installs in one go:** a test on a fresh copy showed that pip went back through dozens of old package versions, for many
  minutes. `constraints.txt` has the exact versions now; finding them takes 17 s, on Python 3.11, 3.12 and 3.13.
- **The app as a download (ADR-029):** signed with our own key instead of the public test key. A search inside the app found the laptop's private
  address and the Windows user name; the release script leaves both out. Installed fresh on the
  OnePlus: it opens, pairs by QR code and reports to the hub. Release v1.0.0 is public.
- **Old paths fixed:** after the move, the help texts of 16 scripts and two error messages still showed the old folders.
- **On GitHub (NX-101):** before the upload, every version of every file was searched for keys and private details. The search found nothing, but
  watching the clips did: the Sprint 1 clip showed the phone's clipboard with an old device key (replaced since). The public history is a cleaned
  copy: the same commits without that clip, and with GitHub's private address instead of the owner's e-mail.
- **Not yet tried on the phone:** the "Take photo" button and the home and college log (NX-1204). They need the owner: to take a photo and to
  allow the location.
