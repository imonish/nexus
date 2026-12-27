# Nexus: full project context (for a new Claude chat)

> **For Claude:** this file hands over the whole Nexus project as it stood on **2026-12-27,
> launch day** (version 1.0.0, all three sprints are built). Read all of it before you answer. It is a snapshot: before you change
> anything, check the real state (`git log`, `pytest`, `docs/progress.md`).

## 0. How to work with the owner

- Write in **plain, simple English**: short sentences, little jargon. Explain a technical word in
  a few words when you use it.
- He is preparing for **AI Engineer interviews**: give a short "why" for each choice so he can
  explain it himself.
- Give commands for **Windows PowerShell**, one command per code block.
- **Ask first**, and show the command, before installing system-level software or changing
  anything outside the repo.
- Steps only he can do (installing apps, signing in to accounts, creating the GitHub repo) go in
  a **clear checklist**. Don't try to do them yourself.
- He keeps a **ticket tracker** (Day 1 = NX-101…105, Day 2 = NX-201…205, Day 3 = NX-301…305, Day 4 = NX-401…405,
  Day 5 = NX-501…505, Day 6 = NX-601…604, Day 7 = NX-701…704, Day 8 = NX-801…805,
  Day 9 = NX-901…904, Day 10 = NX-1001…1004; each ticket shows hours and a priority P0–P2). A ticket is Done only
  when it is built and checked. Say plainly what is not done.
- He pastes a **brief for each day**: goal, tickets, definition of done, and an end-of-day
  summary to write (what was done by ticket ID, what he must do by hand, what is blocked and why,
  and one thing to understand well for interviews in 3–4 simple sentences).
- At the end of each day, update `docs/progress.md`: what was done, what is blocked, ticket IDs.
- **Never print, log or commit secrets** (`PAIRING_SECRET`, device tokens). Git ignores `.env`.

## 1. What we are building

**Nexus** is a personal, local-first AI agent hub. One phone app lets the owner, from anywhere:

- **watch and control his devices**: two Windows laptops and an Android phone (battery, CPU,
  RAM, disk, running apps; later: lock, sleep, open or close apps, kill processes, shut down);
- **give voice commands** to a small local AI model (LLM) that picks the right tool to call;
- **track daily life**: meals (from a photo), receipts (OCR), routines, reminders, check-ins,
  and searchable notes (RAG).

All AI runs **on the owner's own laptop GPU through Ollama**. No paid APIs, no cloud AI; data
stays on his devices. Devices talk only over a **private Tailscale network** (never open router
ports). It is a **15-day sprint** and a **placement portfolio project for an AI Engineer role**,
so code quality, structure, tests and documentation matter.

## 2. The owner and his hardware

- Final-year B.Sc. Data Analytics student, learning to be an AI Engineer.
- **Hub: Lenovo Legion**, Windows 11, RTX 3060 laptop GPU with **6 GB VRAM**, 16 CPU threads,
  ~14 GB RAM. Runs the hub, Ollama and every AI model. Device name in Nexus: `legion`.
- **Lenovo Yoga**, Windows: runs only the laptop agent. Device name: `yoga`.
- **Android phone** (OnePlus / Samsung): will run the Expo app, which also holds the Android agent.

## 3. Rules (from `CLAUDE.md`, the project's instruction file)

**Tech stack (do not swap without asking):** Python 3.11+, FastAPI, Uvicorn, Pydantic v2,
psutil, SQLite (SQLModel or SQLAlchemy), pytest · Ollama with a 3B–4B model as the brain
(default `qwen2.5:3b`) · MCP Python SDK · faster-whisper (speech to text), Piper (text to
speech) · PaddleOCR (receipts), a small vision-language model (meals), ChromaDB (notes RAG) ·
Expo / React Native (TypeScript) · Tailscale (RustDesk only if remote screen is needed).

**Hard constraints**
1. **6 GB VRAM.** Only the brain stays loaded. Specialist models load on demand and unload after
   use (Ollama `keep_alive`). Never design something that needs two large models in VRAM at once.
2. **Security first.** Every device authenticates with a pairing token. Risky actions (kill
   process, shutdown, delete) need an explicit confirmation. Every action goes into an audit log.
   No secrets in code or git: use `.env`, and keep `.env.example` up to date.
3. **Local-first.** No paid APIs; optional cloud keys stay optional.
4. **Out of scope:** iPad/iOS control, vehicles, headphones/earbuds, an always-on camera, a real
   operating system, our own screen streaming.

**Coding conventions:** type hints everywhere; Pydantic models for every request and response;
small modules (no file over ~300 lines without a reason); every feature gets at least one pytest
test; `logging`, not `print`, outside quick scripts; config from environment variables loaded in
one `config.py`; commit messages `type(scope): message (NX-xxx)`, e.g.
`feat(agent): read battery status (NX-201)`.

## 4. Architecture

```
Phone app (Expo)  ──►  HUB on the Legion  ◄──  small "agent" program on each laptop
                         │  FastAPI + WebSockets, SQLite, security (tokens, confirmations, audit log)
                         ├── Guard: only this laptop and Tailscale addresses, limits per address
                         ├── Speech on the CPU: faster-whisper (hear), Piper (speak)
                         ├── Brain: qwen2.5:3b in Ollama (always loaded)
                         ├── MCP client → MCP servers: device, music, notes, routine; at night receipt, vision
                         └── Basket queue + nightly batch (meal photos, receipts, daily summary)
```

- **Phone app** (`mobile/`, Expo + TypeScript): dashboard, remote actions, voice, meal/receipt/
  note logging. No business logic: it calls the hub's REST API and listens on a WebSocket.
- **Hub** (`hub/`, FastAPI): REST for the app, one WebSocket per agent so it can push commands
  without polling. Pydantic validates everything; API docs at `/docs`.
- **Security:** a random pairing token per device (only its hash is stored), a confirmation
  from the phone for risky actions (Day 4), and an audit log (who asked, what ran, the result).
  Tailscale decides who can *reach* the hub; tokens decide whom the hub *trusts*.
- **SQLite** (built on Day 3): devices, status history, audit log; later tasks and
  life-tracker data. Through SQLModel/SQLAlchemy, so Postgres later is a `DATABASE_URL` change.
- **Brain:** turns "is the Yoga charging?" into tool calls and short answers. It never touches
  devices directly: it calls tools on **MCP servers** (Model Context Protocol), one job each.
  Servers that need a model load it on demand and unload it after use.
- **Basket + nightly batch:** heavy, non-urgent AI work waits in a "basket" and runs at night,
  one model at a time, so the GPU stays free during the day.
- **Agents:** a small Python program on each laptop (and inside the phone app). It reports status
  and, from Day 4, runs the actions the hub sends. All decisions are made by the hub.

**One request, end to end** ("Close Chrome on the Yoga", spoken into the phone): the app sends
the audio to the hub → faster-whisper makes text (2 s) → the brain calls the `device` tool
`close_app(chrome, yoga)` → closing is risky, so nothing happens yet: the answer says "Please
confirm" → after Confirm and the PIN in the app the hub sends the command to the Yoga's agent over its WebSocket →
the agent closes Chrome and reports back; the hub writes the audit log → the app shows "Chrome
closed on Yoga" and Piper can say it out loud.

## 5. Sprint plan (15 days)

| Sprint | Days | Theme | Scope | Status |
|---|---|---|---|---|
| 1 | 1–5 | Device hub | Day 1 setup · Day 2 laptop agent · Day 3 hub backend (database) · Day 4 task manager and remote actions · Day 5 mobile app v1 | Done (NX-405 on the Yoga waits) |
| 2 | 6–10 | Brain and voice | Android agent, MCP + brain, voice pipeline (wake word Day 8), scenes and security pass (Day 9), evaluation (Day 10) | Done (NX-902 waits for the owner's Spotify app) |
| 3 | 11–15 | Life tracker | Basket and notes RAG, routines and check-ins, vision + OCR + nightly batch, reports and evaluation, launch (`docker-compose.yml` on Day 15) | Done; to try on the phone |

---

## 6. Day 1 (2026-12-19): kickoff and environment setup

**Goal:** a clean repo, Python and Node ready, Ollama answering from Python, all devices on
Tailscale. Budget about 5.5 h.

| Ticket | What the brief asked | Result |
|---|---|---|
| NX-101 Repo and folders | Folder structure with a README in each folder; `.gitignore` (node_modules, .env, *.db, *.gguf/*.bin/*.safetensors, __pycache__, .venv); `.env.example`; MIT LICENSE; first commit; commands to create the GitHub repo `nexus` and push | ✅ Done; on GitHub since 2026-12-27 |
| NX-102 Python and Node | Check versions; `.venv` + pinned `requirements.txt`; `hub/config.py` with pydantic-settings; `GET /health` → `{"status":"ok","service":"nexus-hub","version":"0.1.0"}`; `tests/setup/test_health.py`; confirm Expo works (the app comes on Day 5) | ✅ Python 3.11.9, Node 26.13.0, npm 11.20.0, Git 2.56.0; `npx create-expo-app@latest --help` works |
| NX-103 Ollama and the brain | Install Ollama, pull `qwen2.5:3b`, `scripts/setup/check_ollama.py` (reply, response time, model name, clear error if Ollama is down), ADR on why 3B | ✅ Ollama 0.40.24; ADR-001. With Ollama stopped the script prints a clear error and exits with code 1 |
| NX-104 Tailscale | `docs/guides/setup-tailscale.md` checklist (install on 3 devices, IPs and MagicDNS names, ping from the Yoga, `/health` from the phone, firewall rule for port 8000 on Tailscale only, why not port forwarding); `scripts/run_hub.ps1` | ✅ Guide and script done. ❌ **Tailscale not installed on any device yet** (owner) |
| NX-105 Docs | `docs/design/architecture.md` (Mermaid + a paragraph per component); README (pitch, features, diagram, stack table, getting started, roadmap, status) | ✅ Done |

**Definition of done:** pytest passes ✅ · `/health` works on the Legion ✅ · `check_ollama.py`
prints a reply and the time ✅ · `progress.md` updated ✅ · repo pushed to GitHub ❌ ·
`/health` opens on the phone over Tailscale ❌. Day 1 ended with 17 tests passing, ruff clean.

**Brain measured (`qwen2.5:3b`):** 0.23 s for a one-sentence answer once loaded (0.03 s for one
word), 128 tokens/s, 2.1 GB VRAM in `nvidia-smi` (2.0 GB in `ollama ps`, 4,096-token context),
loads in 3.7 s (the very first run after the download took 87.8 s, 44 s of it loading).
**Why 3B (ADR-001):** fits 6 GB with room for small helpers, fast enough for commands, good at
JSON and tool calling, free and local. Weaker reasoning and knowledge are accepted: Nexus answers
from tools and notes. If it is not good enough (tested on Day 10 with the set in `data/`):
`qwen3:4b`, then `llama3.2:3b`, then better prompts, never a bigger model. Switching is one
`.env` line (`BRAIN_MODEL`).

## 7. The nine AI models (extra work on Day 1)

All downloaded (~10 GB, 9.6 GB of it Ollama models) and smoke-tested with
`scripts/setup/check_models.py` (checks in `scripts/setup/model_checks.py`); downloads with
`scripts/setup/download_models.py` (`--core` skips the 3 optional ones; re-running is safe, 19 s when
everything is there). Full details: `docs/guides/models.md`.

| # | Job | Model | Runs on | Download | GPU memory | Speed (warm) |
|---|---|---|---|---|---|---|
| 1 | **Brain** | `qwen2.5:3b` (Ollama) | GPU | 1.9 GB | 2.1 GB | 0.23 s per sentence, 128 tok/s |
| 2 | Speech to text | faster-whisper `small`, int8 | CPU | 0.5 GB | none | ~2.0 s for a 3 s sentence (load 2.7 s) |
| 3 | Text to speech | Piper `en_US-lessac-medium` | CPU | 60 MB | none | 0.13–0.23 s for 3 s of speech |
| 4 | Notes search (embeddings) | `nomic-embed-text` (Ollama) | GPU | 0.3 GB | 0.4 GB | 768-number vector |
| 5 | Receipt OCR | PaddleOCR 3.8.0, PP-OCRv6 medium, PaddlePaddle 3.3.1 CPU | CPU | 0.13 GB | none | ~3.1 s per receipt (load 1.2 s) |
| 6 | Meal photos | `qwen3-vl:4b-instruct` (Ollama), since 2026-12-23 | GPU | 3.3 GB | **4.2 GB** | 2.2 s per photo, 91 tok/s (load 3.8–5.3 s) |
| 7 | Wake word *(optional)* | openWakeWord `hey_jarvis` (stand-in; "Hey Nexus" can be trained in Sprint 2) | CPU | 10 MB | none | – |
| 8 | Backup brain *(optional)* | `qwen3:4b` (Ollama) | GPU | 2.5 GB | 3.1 GB | 5.5 s for two sentences after ~450 tokens of reasoning, 91 tok/s |
| 9 | Backup vision *(optional)* | `moondream` (Ollama) | GPU | 1.7 GB | 2.2 GB | ~1 s, 221 tok/s (load 2.5 s) |

**Sharing the 6 GB GPU (measured):** Windows and open apps already use 0.9–1.6 GB. With the brain
kept loaded (`keep_alive: -1`): + `nomic-embed-text` fits (3.5 GB in use); + `moondream` fits
(5.2 GB); + the meal model does **not** fit: Ollama unloads the brain by itself, and the next
command waits 2.85 s for it to reload. `ollama ps` reports less than the real use; plan with
`nvidia-smi` numbers. So: notes search can run any time; **meal photos go to the nightly batch**;
`moondream` is the daytime fallback for photos; the backup brain replaces the brain, never runs
beside it. **ADR-002:** speech and OCR run on the CPU (zero VRAM, fast enough); the next steps if
too slow are whisper `base.en` or whisper on the GPU (needs cuBLAS and cuDNN 9), and an older
PaddlePaddle or PP-OCRv5 mobile models.

**Where the model files live** (never in git): Ollama `%USERPROFILE%\.ollama\models`; whisper
`%USERPROFILE%\.cache\huggingface\hub\models--Systran--faster-whisper-small`; Piper
`%USERPROFILE%\.cache\piper` (`PIPER_VOICE`); PaddleOCR `%USERPROFILE%\.paddlex\official_models`;
openWakeWord **inside `.venv`** (so it must be downloaded again whenever `.venv` is rebuilt).

**Problems hit while installing, and the fixes**
1. Long folder paths broke onnxruntime and other packages ("The filename or extension is too
   long"): their DLLs passed Windows' 260-character limit. Fix: keep the repo on a short path.
2. `localhost` is slow on Windows (tries IPv6 first, ~2 s per call). Fix: `OLLAMA_URL` uses
   `http://127.0.0.1:11434`.
3. PaddlePaddle 3.3.1 crashes in its oneDNN code (`ConvertPirAttribute2RuntimeAttribute not
   support`). Fix: `enable_mkldnn=False` (a bit slower; fine in the nightly batch).
4. `qwen3:4b` always reasons first, even with `think: false` (the reasoning lands in the reply).
   Fix: `think: true`, so Ollama returns the reasoning separately.
5. `moondream` gives empty answers to short questions. Fix: ask "Describe this image."
6. PaddleOCR's default model changes between versions. Fix: versions are pinned.
7. The Ollama app logs `401` errors for `/api/me` (it checks for an ollama.com account). Harmless.
8. `hey_jarvis` is only a stand-in wake word (see the table).
9. Whisper on the GPU needs extra NVIDIA libraries, so it runs on the CPU (ADR-002).

## 8. Day 2 (2026-12-20): Windows laptop agent

| Ticket | Result |
|---|---|
| NX-201 Battery, charging, CPU, RAM, uptime | ✅ `agents/windows/collector.py`, plus disk use and the computer's name. psutil cannot tell "charging" from "plugged in and full", so the field is `plugged_in` |
| NX-202 Running processes | ✅ Name, PID, CPU (a share of the whole CPU, as in Task Manager) and memory; sends the total count and the 15 busiest (highest CPU, then most memory) |
| NX-203 Status JSON to the hub every 5 s | ✅ WebSocket `/ws/agent`; shared message models in `hub/devices/protocol.py`; per-device pairing tokens; `GET /devices`; `scripts/devices/show_devices.py` (`--watch` redraws every 5 s) |
| NX-204 Auto-reconnect | ✅ Waits a random part of 1 s, then 1, 2, 4, 8, 16, at most 30 s between tries; stops if the hub refuses the token |
| NX-205 Collector unit tests | ✅ 12 tests. 60 new tests on Day 2, **77 in total**, all pass; ruff clean |

**How it works**
- **One WebSocket per agent (ADR-003).** The agent connects to the hub, so the laptop opens no
  port of its own, and the hub can push commands down the same connection from Day 4. It sends a
  `StatusReport` every 5 s, counted start to start. Reconnecting uses the websockets library's
  own retry loop (`async for ... in connect(...)`), which retries network errors and HTTP 5xx.
- **Pairing tokens on Day 2 (ADR-004, replaced on Day 3 by ADR-005, see section 9):**
  token = `HMAC-SHA256(PAIRING_SECRET, "nexus-device-token:v1:<device>")`.
  `scripts/devices/pair_device.py <device>` prints the two lines for that device's `.env`
  (`AGENT_DEVICE_ID`, `AGENT_TOKEN`). The agent sends `Authorization: Bearer <token>` and
  `X-Nexus-Device: <device>` in the handshake headers, never in the URL. The hub makes the token
  again and compares with `hmac.compare_digest` (same time for every wrong guess). Bad token:
  the WebSocket is refused (HTTP 403) and `GET /devices` answers 401. If the secret is shorter
  than 32 characters or still the example value, every device is refused. Device names match
  `^[a-z0-9][a-z0-9-]{0,31}$`; `show_devices.py` signs in as the device `cli`.
- **StatusReport JSON** (~1.4 KB): `type:"status"`, `collected_at`, `system` {hostname,
  cpu_percent, cpu_count, ram_total_mb, ram_used_mb, ram_percent, disk_total_gb, disk_used_gb,
  disk_percent, uptime_seconds, battery {percent, plugged_in, minutes_left} or null},
  `process_count`, `top_processes` [{pid, name, cpu_percent, memory_mb}].
- **Hub endpoints:** `GET /health` (open), `GET /devices` (token needed; a list of
  {device_id, online, last_seen, status}), `WS /ws/agent`. The hub keeps only the latest report
  of each device, **in memory**, until the database (Day 3).
- **Agent settings** (`AGENT_*` in `.env`, `agents/windows/config.py`): an empty value means the
  default; an empty device name means the computer's name in lower case; the hub URL must start
  with `ws://` or `wss://`.
- **Agent exit codes:** 2 = no token or bad settings (it says how to pair); 1 = the hub refused
  the token (HTTP 403). "connect failed; reconnecting in N seconds" = hub not running or not
  reachable; "Lost the hub (...); reconnecting" = nothing to do, it comes back by itself.

**Bugs found and fixed:** (1) the first report always said CPU 0%: psutil remembers CPU readings
*per thread* and the agent reads on a worker thread, so the collector now measures CPU between its
own readings (a test reads from a worker thread); (2) the token would have shown in DEBUG logs
through the websockets library, so the agent keeps that library at INFO (a test checks it);
(3) reports drifted to every 5.4 s, now scheduled start to start.

**Measured on the Legion (end to end):** first report 2.0 s after the agent started, then every
4.96–5.00 s; one reading takes ~0.44 s (Windows blocks direct access to ~151 of ~265 processes,
and psutil reads those through a ~3 ms fallback each); agent cost 8.4% of one core = 0.53% of
the CPU, 39 MB RAM; hub starts in 1.7 s; hub killed → the agent noticed in 3.4 s, kept trying,
and reported again 0.7 s after the hub came back; agent killed → shown offline in 0.2 s; a token
used under another device's name → refused; **no secret in any log** at DEBUG level. The Yoga
setup was rehearsed with only `requirements-agent.txt` (5 packages, 36 MB).

**Trade-offs we accepted:** a crashed hub is noticed only at the next report (≤ 5 s); a laptop
that vanishes silently (Wi-Fi off, asleep) is noticed by the WebSocket ping, up to ~40 s; an
offline laptop leaves no history; one device's token cannot be cancelled alone (changing the
secret cancels all, and every device pairs again); tokens never expire; Nexus does not encrypt
`ws://` itself (WireGuard does, inside Tailscale), which is one more reason never to open the
port to the internet. **Never start uvicorn with `--log-level debug`** where logs are kept: it
prints the tokens (`run_hub.ps1` does not).

**Set up the Yoga later** (after GitHub and Tailscale): install Python 3.11+ ("Add to PATH") and
Git; `git clone https://github.com/imonish/nexus.git C:\dev\nexus`; `python -m venv .venv`;
`.\.venv\Scripts\python.exe -m pip install -r requirements-agent.txt`;
`Copy-Item .env.example .env`. On the Legion run `pair_device.py yoga` and put the two printed
lines in the **Yoga's** `.env`, with `AGENT_HUB_URL=ws://<Legion's Tailscale name>:8000/ws/agent`.
Then `.\scripts\run_agent.ps1` on the Yoga.

## 9. Day 3 (2026-12-20): hub backend

| Ticket | Result |
|---|---|
| NX-301 SQLite schema: devices, status, actions_log (1 h, P0) | ✅ `hub/database.py` (SQLModel tables), `hub/devices/store.py` (every read and write) |
| NX-302 REST endpoints: register device, latest status (1.5 h, P0) | ✅ `hub/devices/api.py` (endpoints below) |
| NX-303 WebSocket that pushes live status to clients (2 h, P0) | ✅ `hub/devices/live.py`: `/ws/live` |
| NX-304 Device pairing token so only your agents can connect (1 h, P0) | ✅ Random tokens stored hashed (ADR-005) |
| NX-305 Swagger docs check and error handling (0.5 h, P2) | ✅ `/docs` with an Authorize button and every error documented |

**Tables (`data/nexus.db`, git-ignored):**
- `devices`: `id` (e.g. legion), `kind` (`laptop` | `phone` | `app`), `token_hash` (SHA-256),
  `created_at`, `last_seen`.
- `status`: one row per report: `device_id`, `received_at` (hub clock), `collected_at` (agent
  clock), `cpu_percent`, `ram_percent`, `disk_percent`, `battery_percent`, `plugged_in`, and
  `report_json` (the full report). Index on (device_id, received_at). Rows older than
  `STATUS_RETENTION_HOURS` (24) are deleted, checked at most every 10 minutes.
- `actions_log` (audit log): `at`, `actor` (owner / device id), `action` (`device.registered`,
  `device.repaired`, `device.removed`, `agent.connected`, `agent.disconnected`,
  `agent.refused`), `device_id` (no foreign key, so it outlives a removed device), `result`
  (`ok` / `refused` / `error`), `detail`.
- Datetimes are stored as UTC (SQLite drops the zone; `as_utc` puts it back). SQLite runs in
  WAL mode with foreign keys on. Tables are made with `create_all` (no Alembic yet).

**Sign-in (ADR-005, replaces Day 2's HMAC tokens):**
- Pairing creates a random token (`secrets.token_urlsafe(32)`), shown **once**; only its
  SHA-256 hash is stored (plain SHA-256 is enough for 256-bit random tokens; bcrypt is for
  guessable passwords).
- Device: `Authorization: Bearer <token>` + `X-Nexus-Device: <id>` (the agent is unchanged).
  **Owner:** `Authorization: Bearer <PAIRING_SECRET>` with no device header.
- Rights: owner = everything; `app` = read devices, status, history and `/ws/live`;
  `laptop` / `phone` = only send status on `/ws/agent`.
- Removing a device or pairing it again (`replace`) cancels its token and closes its open
  connection at once. Refusals and every pairing/removal/connection go to `actions_log`.
- `scripts/devices/pair_device.py <id> [--kind laptop|phone|app] [--replace]` pairs directly in the
  database (the hub may be running or not) and prints the `.env` lines once.
  `scripts/devices/show_devices.py` now signs in as the owner.

**REST (all errors are `{"detail": "..."}`):**

| Method and path | Who | Answer |
|---|---|---|
| `POST /devices` {device_id, kind, replace} | owner | 201 {device_id, kind, token}; 409 if already paired |
| `GET /devices` | owner, app | list of {device_id, kind, online, created_at, last_seen, status} |
| `GET /devices/{id}` | owner, app | one device; 404 |
| `GET /devices/{id}/status` | owner, app | {device_id, received_at, status}; 404 if no device or no report yet |
| `GET /devices/{id}/history?limit=60` | owner, app | newest first: received_at, cpu, ram, disk, battery, plugged_in |
| `DELETE /devices/{id}` | owner | 204; 404 |
| `GET /actions?limit=50` | owner | audit log, newest first |
| `GET /health` | anyone | {"status":"ok",...} |

401 = missing or wrong token; 403 = signed in but not allowed; 422 = bad input (e.g. a device
id with spaces); 500 = a bug, answered with a plain message (details only in the hub's log).

**Live WebSocket `/ws/live` (owner or app; same headers):** first `{"type":"snapshot",
"devices":[...]}`, then `{"type":"status", device_id, received_at, status}`,
`{"type":"presence", device_id, online, at}`, `{"type":"device_added", device}` and
`{"type":"device_removed", device_id}` as they happen. Each app has a queue of 100 updates;
when full, the oldest is dropped (ADR-006). Agents' reports are saved, then pushed.

**Code layout now:** `hub/main.py` (app factory, lifespan creates tables, catch-all 500
handler), `config.py`, `database.py`, `store.py`, `security.py`, `auth.py`, `api.py`,
`agents.py` (`/ws/agent`), `live.py` (`/ws/live`, presence, feed), `schemas.py`,
`protocol.py`. The single file `devices.py` from Day 2 was removed. Database calls in async code run with
`asyncio.to_thread`.

**Verified:** 110 tests pass (store 9, API 14, agent socket 8, live 6, security 17, pair 4,
show_devices 7, plus the older ones); ruff clean. End to end on the Legion: hub up in 1.9 s,
first report stored 1.7 s after the agent started, live updates every 4.99 s, wrong tokens
refused (401/403), an `app` cannot read the audit log, a removed device's token stops working,
history survives a hub restart (agent back in 2.3 s), no secret in any log, database 32 KB.
Fixed: the SQLite path was percent-encoded on Windows. Known limit: if the hub is killed hard,
the agent's "disconnected" entry is missing from the audit log. New dependency:
`sqlmodel==0.0.51` (SQLAlchemy 2.1.10).

## 10. Day 4 (2026-12-20): task manager and remote actions

| Ticket | Result |
|---|---|
| NX-401 Endpoint: list processes for a device (1 h, P0) | ✅ `GET /devices/{id}/processes?sort=cpu\|memory\|name&limit=300` (owner or app) asks the agent live |
| NX-402 Kill process and open app actions in the agent (1.5 h, P0) | ✅ `agents/windows/actions.py` |
| NX-403 Confirmation step required for risky actions (1 h, P0) | ✅ 202 + action id, then confirm or cancel (ADR-007) |
| NX-404 Write every action to the audit log (1 h, P0) | ✅ every step logged and pushed to `/ws/live` |
| NX-405 Install agent on the Yoga as a startup service (1 h, P1) | 🟡 `scripts/setup/install_agent_task.ps1` written and dry-run on the Legion; installing on the Yoga waits for the Yoga, NX-101 and NX-104 |

**Command channel (`hub/devices/commands.py`, ADR-007):** the hub sends commands down the agent's
existing `/ws/agent` WebSocket (no new port). Hub → agent:
`{"type":"command","id":"<random hex>","action":"list_processes"}`,
`{..."action":"kill_process","pid":4321,"name":"notepad.exe"}`,
`{..."action":"open_app","app":"notepad"}`. Agent → hub:
`{"type":"result","id":"<same>","ok":true,"message":"Closed notepad.exe (PID 4321)","processes":[...]}`.
`CommandBus` keeps one future per command id; an answer from a different device is ignored;
no answer within `COMMAND_TIMEOUT_SECONDS` (10) = failed ("it may still have done it"); a
disconnect fails the waiting commands. Models in `hub/devices/protocol.py` (`AgentCommand`,
`CommandResult`, `AGENT_MESSAGE_ADAPTER`); `StatusReport` gained `apps` (the agent's app names).

**REST (owner or an `app` device; a laptop token gets 403):**

| Method and path | Answer |
|---|---|
| `GET /devices/{id}/processes` | {device_id, process_count, processes}; 503 offline, 504 no answer, 502 agent failed |
| `POST /devices/{id}/actions` {"action":"kill_process","pid","name"} | **202** {action_id, summary, state:"needs_confirmation", expires_at}; 403 for protected processes; 503 offline |
| `POST /devices/{id}/actions` {"action":"open_app","app":"notepad"} | 200 {state:"done" or "failed", message}: not risky, runs at once |
| `POST /actions/{action_id}/confirm` | 200 done/failed; 403 if not the same caller; 404 unknown or used; 410 expired (`ACTION_CONFIRM_SECONDS`, 60) |
| `POST /actions/{action_id}/cancel` | 200 {state:"cancelled"} |

Waiting confirmations live in memory (`PendingActions`), so a hub restart cancels them.
`RISKY_ACTIONS = {"kill_process"}` (shutdown, restart and delete join on Day 9). `/ws/live` also
sends `{"type":"action", action_id, device_id, action, summary, state, message, by}`.

**Audit log entries:** `action.requested` (pending), `action.refused` (refused / offline),
`action.confirm` or `action.cancel` refused (wrong caller), `action.cancelled`,
`action.expired`, `action.kill_process` / `action.open_app` (ok / error; the detail ends with
the agent's message, with "(confirmed)" when it was confirmed).

**Agent safety (`agents/windows/actions.py`, checked even though the hub checks too):**
`PROTECTED_PROCESSES` in `hub/devices/protocol.py` (System, Registry, MemCompression, smss, csrss,
wininit, winlogon, services, lsass, svchost, dwm, fontdrvhost, tailscaled...); never its own
PID or its parent; closes a PID only if its name still matches (Windows reuses PIDs);
`psutil.terminate()` ends it at once, then waits up to 5 s; Access denied gives a clear message.
`open_app` uses only `AGENT_APPS` (`name=program;...`, default
`notepad=notepad.exe;calculator=calc.exe`) via `os.startfile`: no shell, no arguments from the
hub. The agent runs two tasks on one socket (send status, answer commands) in an
`asyncio.TaskGroup`; each command runs in a worker thread.
`python -m agents.windows --log-file logs\agent.log` writes a rotating log (1 MB × 3).

**Startup (NX-405):** `scripts/setup/install_agent_task.ps1` registers the Task Scheduler task
"Nexus Agent": at logon of the current user, `pythonw.exe -m agents.windows --log-file
logs\agent.log` in the repo folder, restarted every 1 min if it stops, runs on battery, no
admin. `-DryRun` checks `.venv` and `.env` (never prints the token); `-Uninstall` removes it. A
logon task and not a service, because a service runs in hidden session 0 and could not show
opened apps. Not registered on the Legion yet (it waits for the owner's OK). Yoga checklist:
repo outside OneDrive (e.g. `C:\dev\nexus`), `requirements-agent.txt`, Tailscale, pair `yoga` on
the Legion, `.env` lines + `AGENT_HUB_URL=ws://<legion>:8000/ws/agent`, run once, then install.

**Verified:** 141 tests pass (remote actions 16, agent actions 13 closing a real test process,
agent connection 9). End to end on the Legion: 267 processes listed in 0.5 s; closing a test
process 202 → confirm → done in 5 ms; a wrong name refused; System and MemCompression 403;
`open_app cmd` refused; Calculator opened, then closed through confirm; all in the audit log;
no secret in logs. Fixed: a flaky Day 3 test (the "agent.disconnected" audit write is now
`asyncio.shield`ed so a cancelled handler cannot drop it); `MemCompression` added to the
protected list.

## 11. Day 5 (2026-12-20): phone app v1 and Sprint 1 review

| Ticket | Result |
|---|---|
| NX-501 Expo app: device cards with battery, online, CPU (2 h, P0) | ✅ `mobile/src/DevicesScreen.tsx` |
| NX-502 Task manager screen with close-app button (1.5 h, P0) | ✅ `mobile/src/ProcessesScreen.tsx` |
| NX-503 Connect over Tailscale on mobile data (1 h, P0) | ✅ tested on the OnePlus 11 through Tailscale; it opened Calculator and Notepad on the Legion |
| NX-504 App PIN lock before any control action (1 h, P1) | ✅ `mobile/src/pin.ts`, `ConfirmSheet.tsx` (ADR-008) |
| NX-505 Sprint 1 review: record a 30-second demo clip (0.5 h, P1) | ✅ Recorded; only on the Legion, not in git (it shows an old device key) |

**The app (`mobile/`, Expo SDK 58.1, React Native 0.88, React 19.3, TypeScript 6.0):** all in
the one project folder. Screens: Connect (hub address, device id, token; tested with
`GET /devices` before saving; 401 → "pair the app again", 403 → "this token belongs to a
laptop") → Choose a PIN (4–8 digits, twice, one repeated digit refused) → Devices (cards: online
dot, battery label, CPU and RAM bars, "last report N s ago"; only laptops/phones, online first;
"Forget this hub") ↔ Task manager (sort chips CPU/Memory/Name, search by name or exact PID,
Refresh, Close per row, "Open <app>" buttons from the laptop's `status.apps`).
Code: `App.tsx` (state machine), `src/types.ts` (hub JSON), `src/logic.ts` (pure helpers),
`src/api.ts` (`HubClient`: devices, processes, requestAction, confirm, cancel; `HubError`;
status 0 = "Cannot reach the hub at ... Is it running, and is Tailscale on?"), `src/live.ts`
(`useLiveDevices`: WebSocket `/ws/live` with headers on the phone, backoff 1→30 s; polling every
5 s in a browser), `src/storage.ts` (SecureStore / localStorage), `src/pin.ts` (salted SHA-256
via expo-crypto; `PinGuard`: 5 wrong → 30 s lock), `src/ui.tsx`, `src/ConfirmSheet.tsx`.

**Close flow:** tap Close → `POST /devices/{id}/actions` kill_process → 202 → PIN sheet (summary
+ "unsaved work is lost") → right PIN → `POST /actions/{id}/confirm` → banner "Closed ..." and
the list reloads. Cancel calls `/cancel`. 410 → "took too long, tap Close again". Open app also
asks for the PIN, then `POST .../actions` open_app.

**Hub:** `CORS_ORIGINS` (comma list, empty by default) adds `CORSMiddleware` (GET/POST/DELETE;
Authorization, Content-Type, X-Nexus-Device) for the browser preview only.
`.claude/launch.json` has `hub-dev` (CORS for localhost:8081), `agent` and `mobile-web`.

**Verified:** 143 pytest + 24 jest tests, `tsc` and ruff clean, expo-doctor 20/20. In a browser
on the Legion with the real hub and agent: wrong token message; PIN 1111 refused; Legion card
live; 270 processes; dwm.exe refused by the hub; a test process closed after a wrong then right
PIN; all in the audit log. The throwaway `web-preview` device was unpaired afterwards. Fixed:
browser "Illegal invocation" from calling a stored `fetch` (now a wrapper, with a test); added a
Refresh button.

**Sprint 1 review:** the device hub works end to end; what is left is manual (GitHub, Tailscale,
Yoga, phone test, demo clip).

## 11b. Day 6 (2026-12-20): Android phone agent (Sprint 2 starts)

| Ticket | Result |
|---|---|
| NX-601 Phone battery and charging status to hub (1 h, P0) | ✅ tested on the OnePlus (90 %, on battery) |
| NX-602 Location to hub, shown on a map in the app (2 h, P0) | ✅ within 13 m, OpenStreetMap map + "Open in Maps" |
| NX-603 Ring my phone: loud sound on command from a laptop (1.5 h, P0) | ✅ rung from the Legion; heard; Stop worked |
| NX-604 Background updates when the app is closed (1.5 h, P1) | ✅ our own release APK; with the app closed the phone sent a background report by itself |

**Design (ADR-009):** new device kind `phone` = the Nexus app on the Android phone; it reports
itself *and* reads/controls with one token (`app` stays control-only, e.g. a browser; `laptop`
only reports). `PhoneReport` (type `phone_status`: model, os_version, battery {percent, state in
charging/full/not_charging/unplugged/unknown, low_power_mode}, location {lat, lon, accuracy_m,
located_at} or null, background) goes into a new `phone_status` table. New routes: `GET /me`
(the caller's name and kind) and `POST /agent/report` (one report over HTTP for the background
task; does not mark online). New action `ring_phone` (5–120 s, not risky, runs at once; the app
asks the PIN first). Kind checks: ring only to phones, kill/open/process list only to laptops,
else 400 + `action.refused`. The laptop agent refuses "ring".

**App:** `src/phoneAgent.ts` (`usePhoneAgent`: `/ws/agent` with headers, report on open, every
60 s and on charger change, answers `ring`, backoff 1→30 s; location watch: balanced, 60 s /
25 m), `src/phoneStatus.ts`, `src/ringer.ts` (expo-audio loop of our generated `assets/ring.wav`
+ vibration; plays on the media stream), `src/PhoneCard.tsx`, `src/PlaceMap.tsx` (WebView) and
`PlaceMap.web.tsx` (iframe), `src/background.ts` (TaskManager + expo-background-task, every
~15 min; loads those modules only outside Expo Go). `App.tsx` calls `me()`; kind phone on
Android starts the agent; a full-screen "Stop ringing" modal shows on every screen. The connect
screen suggests `phone --kind phone` (or `browser --kind app` on web). New packages: expo-audio,
expo-background-task, expo-battery, expo-device, expo-location, expo-task-manager, expo-asset,
react-native-webview. `app.json` has the expo-location plugin (while-in-use only).

**Verified:** 159 pytest + 37 jest, tsc and ruff clean, expo-doctor 20/20, Android bundle
builds. Browser test with a pretend phone (throwaway `test-phone`, removed). Real phone over
Tailscale: paired as `phone`, reports arrive, the Legion rang it. Fixed: background modules
could crash Expo Go at start (now lazy, with a test).

**NX-604, our own build (evening of Day 6):** owner chose a local build. Installed (owner OK):
Temurin JDK 17.0.21 and Android Studio 2026.2.3; SDK in `%LOCALAPPDATA%\Android\Sdk` (platform
37, build-tools 36 and 37). NDK 27.1.12297006 and CMake 3.22.1 were downloaded by hand from
dl.google.com (Gradle's downloader hung at 0 bytes), SHA-1 checked. `app.json`: package
`com.nexushub.app`, blocked permissions (record audio, overlay, old storage), expo-build-properties
with `usesCleartextTraffic` and R8 keep rules for WorkManager (the first release APK crashed at
start: R8 removed `WorkDatabase_Impl`'s constructor; found with `adb logcat -b crash` over USB).
`npx expo prebuild` makes `android/` (git-ignored); `gradlew assembleRelease` makes a 66 MB APK.
Installed over USB with adb, paired again as `phone` (the owner made a new token). With the app
closed 20 min, `POST /agent/report` arrived with `background: true` (battery, no location: we
only ask "while using the app"). Known gap: the map is white in the release app.

**Owner's new UI (received end of Day 6):** a full Expo Router app (glass design, five themes,
tabs Home / Assistant / Basket / Life / More, TanStack Query, zustand, a mock hub) built in
another chat against a planned `/api/v1` API, with Google Maps. **Done, on branch `feat/new-ui`
(ADR-010):** it is now `mobile/`, on the real hub where the feature exists (devices, processes,
actions, ring, phone reports), with labelled demo data for later days and OpenStreetMap instead of
Google Maps. The app parts described above (`App.tsx`, `src/...`) were replaced: see the file list
in `mobile/README.md`. `lib/hub/adapter.ts` translates the hub's JSON for the screens. Closing an
app needs the PIN; Open app and Ring do not (the owner's design; he may still change this).

**Day 6 wrap-up (2026-12-22):** tested in a browser on the real hub. Fixed: the confirm sheet did
not name what it would close; every phone was called "This phone"; 8 ESLint errors. 159 pytest +
44 jest, everything clean. Tested on the real phone too, where the task manager had frozen the
whole phone (315 blurred rows): it now draws 30 rows without blur. Merged into `main`.

## 11c. Day 7 (2026-12-22): MCP and the brain

| Ticket | Result |
|---|---|
| NX-701 Device MCP server (P0) | ✅ `mcp_servers/device/`: `get_status`, `list_processes`, `open_app`, `close_app`, later `run_scene` |
| NX-702 Brain as MCP client (P0) | ✅ `hub/brain/`, `POST /assistant/message {text}` → {reply, tool_calls, pending_action, timings_ms} |
| NX-703 Text command box in the app (P0) | ✅ the Assistant tab on the real hub, with a Confirm card that needs the PIN |
| NX-704 Prompt and tool descriptions tuned (P1) | ✅ with a test set: 31/38 → 57/62 → 62/62 |

**How a question is answered (`hub/brain/agent.py`, ADR-011, ADR-012):**
1. Plain rules first (`shortcuts.py`): small talk goes to the model without tools and with one line of
   instruction; "shut down the Legion" gets a fixed "cannot do that yet".
2. `topics.py` decides which tools the model sees: always the device tools; music and scene tools only
   when the question sounds like them (eight tools at once made the 3B model worse at everything).
3. The model (Ollama `/api/chat`, temperature 0, 4,096 tokens) picks tools; at most 4 rounds. The MCP
   servers run in memory (`Client(server)`), a new one per question, tied to the caller's rights.
4. `checks.py` compares its wish with the question: `close_app` only for an app the owner named; "the
   laptop" means the one that is online; "Is Notepad running?" always asks for that app; a "how"
   question without any number in the answer, or a claim about power or a percentage that no tool
   gave, gets the tool's own sentence.
5. After an action the **hub** writes the reply from the real result. `close_app` never closes: it returns
   `pending_action`, and the app confirms it with `POST /actions/{id}/confirm` after the PIN.
6. The question is not stored; the audit log gets `assistant.asked` with the tools' names.

Tools answer in short sentences, not JSON: a 3B model repeats them more reliably.

## 11d. Day 8 (2026-12-22): voice

| Ticket | Result |
|---|---|
| NX-801 Push-to-talk (P0) | ✅ hold the mic; the sound is the raw request body (Expo's `fetch` cannot send a file in a form) |
| NX-802 faster-whisper (P0) | ✅ `hub/speech/engine.py`: `small`, int8, CPU, `beam_size=1`, voice filter, a hint with our names |
| NX-803 Piper (P0) | ✅ `POST /assistant/voice` → also `transcript` and `audio_url`; `GET /assistant/audio/{id}` for 10 min, only for the asker |
| NX-804 Latency (P1) | ✅ `scripts/evaluate/measure_voice.py`: hear 2.04 s, think 1.12, speak 0.14, **total 3.32 s** (slowest 4.44) |
| NX-805 Wake word (P2) | 🟡 `agents/wake/`, off until started; works with recordings, not yet tried with a real microphone |

Speech is a module of the hub, not an MCP server (ADR-013): the model never decides to listen. Whisper
and Piper stay loaded in RAM (the hub needs about 0.5 GB). Spoken answers are cut to 220 characters.

## 11e. Day 9 (2026-12-22): scenes, Spotify, security

| Ticket | Result |
|---|---|
| NX-901 "I'm home" (P0) | ✅ `SCENES` in `.env`, `hub/devices/scenes.py`, action `run_scene`, `GET /scenes`, a tile on Home. Only opens allowed apps and plays music, so no PIN (ADR-014) |
| NX-902 Spotify (P1) | 🟡 `hub/spotify/`, `mcp_servers/music/`, `scripts/setup/spotify_login.py` (PKCE, no secret; ADR-015). Needs the owner's developer app and Premium |
| NX-903 Security review (P0) | ✅ `docs/design/security.md`: seven findings fixed, known limits listed |
| NX-904 Rate limits and validation (P1) | ✅ `hub/security/guard.py` (ADR-016): per address and minute 300 requests, 30 questions, 20 wrong tokens; 64 KB bodies, 5 MB recordings; unknown fields refused |

Findings: Windows' own `python.exe` rules let the home network in (the hub now refuses every address that
is not this laptop or Tailscale); a removed device kept its live connection (now closed within 10 s); no
limits at all; a device could be named `owner`; the app's PIN lock was always 30 s (now doubles up to 1 h);
Activity in the app was demo data (now the real audit log).

## 11f. Day 10 (2026-12-22): evaluation, end of Sprint 2

| Ticket | Result |
|---|---|
| NX-1001 50 test commands (P0) | ✅ 126 in `data/eval/assistant.json` |
| NX-1002 Accuracy and latency (P0) | ✅ **22 of 24** never-seen questions right on the first try; 126/126 after the fixes; 0.30 s per answer |
| NX-1003 Fix the top 5 failures (P0) | ✅ five and three smaller ones, listed in `docs/results/evaluation.md` |
| NX-1004 Demo clip (P1) | ✅ `docs/demo/sprint2.mp4`, from the browser version with the real hub |

`scripts/evaluate/eval_assistant.py` runs the real model and the real MCP tools on made-up devices, so it is safe and
repeatable. Several mistakes were only found by using the real hub ("I'm Qwen, created by Alibaba
Cloud"; a quiet Notepad reported as closed; "on battery" with the charger in); each became a new test question.

## 11g. Day 11 (2026-12-23): basket and notes memory (Sprint 3 starts)

| Ticket | Result |
|---|---|
| NX-1101 Basket upload with a type tag (P0) | ✅ table `basket` + files in `data/photos/`; photos stay "pending" until Day 13 |
| NX-1102 Notes MCP server (P0) | ✅ `save_note`, `search_notes`, offered only for questions about notes |
| NX-1103 ChromaDB note search (P0) | ✅ right note first for 12 of 12 questions; SQLite holds the notes, ChromaDB is only an index |
| NX-1104 Voice note (P1) | ✅ up to 2 minutes, `POST /notes/voice`; the recording is not kept |

Decisions: ADR-017 (basket) and ADR-018 (notes). Branch `feat/life-tracker`. The plan for Days 12 to 14, from the
owner's board, is at the end of the Day 10 part of `docs/progress.md`. Checked in the browser version, not on the phone yet.

## 11h. Days 12 to 14 (2026-12-23): routines, photo reading, reports

| Ticket | Result |
|---|---|
| NX-1201, NX-1203 Routines and check-ins (P0) | ✅ `hub/life/`, Life tab |
| NX-1202 Notifications (P0), NX-1204 Geofence (P1) | ✅ built, in `mobile/lib/reminders/` and `mobile/lib/places/`; not tried on the phone yet |
| NX-1301 Receipt server (P0) | ✅ PaddleOCR in its own process, then the brain; 77 of 80 fields right (NX-1403) |
| NX-1302 Vision server (P0) | ✅ `qwen3-vl:4b-instruct` (ADR-022, before: `qwen2.5vl:3b`), finds about two thirds of the foods |
| NX-1303 Calorie range (P1) | ✅ `data/nutrition_in.csv`, 101 foods, approximate values |
| NX-1304 Nightly batch (P0), NX-1305 VRAM (P1) | ✅ `hub/nightly/`, 02:00 or "Read now"; at most 5.4 of 6 GB in use |
| NX-1401 Daily summary (P0), NX-1402 Weekly report (P1) | ✅ `hub/reports/`: Python counts, the brain writes, the hub checks |
| NX-1404 Evaluate 20 meal photos (P1) | ✅ 64% of foods found, calories 27% off on average (10 test photos, docs/results/evaluation.md) |

Decisions: ADR-019 (places stay on the phone), ADR-020 (one batch, one model at a time), ADR-021 (the hub counts).

## 11i. Day 15 (2026-12-23): launch, version 1.0.0

No board and no ticket numbers for this day. Built: deleting a note or photo, routines by voice (`mcp_servers/routine/`,
`hub/brain/routines.py`, `hub/brain/when.py`, ADR-023), `python -m hub` and `scripts/setup/install_hub_task.ps1`, the Docker
files (ADR-024, **never started**), README, `docs/launch/demo-script.md`. 455 pytest and 81 jest tests, 162 of 162 questions.
Everything is merged to `main`, tag `v1.0.0`, only on the Legion.

## 11j. Launch day (2026-12-27): lion UI, QR pairing, launch pack

Branch `feat/lion-ui`. The owner gave a 3D lion (`lion.sog.zip`) and a preview app to use as the look: it is behind the whole app,
with three home screens to choose from (ADR-025). Phones pair by scanning a QR code inside the app (`Pair a phone.cmd`, `hub/security/joining.py`,
ADR-026). The hub no longer asks huggingface.co at the start. Resume lines, a LinkedIn post and a college slide are in `docs/launch/`,
the retrospective in `docs/results/retrospective.md`. Tests: 465 hub, 108 app.

## 12. Where things stand now (2026-12-27)

- **Location:** the project is in `OneDrive\Documents\New folder` on the Legion (a short path,
  about 45 characters, which avoids problem 1 above). All work is committed **locally**; there
  is no GitHub remote yet.
- **`.env`** holds a real random `PAIRING_SECRET` (the owner key) and the Legion's Day 3 token
  (`legion` was paired again under ADR-005). Git ignores it; OneDrive uploads it.
- **`.venv`** (~1.3 GB, with the AI packages and `sqlmodel`) is inside the project. OneDrive
  uploads it too. Database: `data/nexus.db`.
- Phone app: `mobile/` with its `node_modules` (Node.js v26 is installed). The OnePlus 11 now
  runs **our own release build** (`com.nexushub.app`, the "Nexus" icon; build steps in
  `mobile/README.md`), not Expo Go. Hub address in the app: `http://<legion>:8000`.
  `phone` (kind phone) is paired (re-paired with a new token on Day 6 evening); its token lives
  only on the phone. Expo Go still works for quick tests: in `mobile/`
  `$env:REACT_NATIVE_PACKAGER_HOSTNAME="<legion>"; npx expo start`, open
  `exp://<legion>:8081`. USB debugging is on for adb. The old `phone-app` and the test
  `browser` device were unpaired at the end of Day 6; paired now: `legion` (laptop) and `phone`
  (phone).
- **Tailscale:** installed on the Legion (Tailscale name `nova`) and the phone
  (`oneplus-11`), same account. Firewall rule "Nexus Hub (Tailscale only)"
  allows TCP 8000 and 8081 from 100.64.0.0/10 on the Tailscale adapter. The Yoga is not on it yet.
- The hub and the agent start by themselves at sign-in (tasks "Nexus Hub" and "Nexus Agent", since 2026-12-27; logs in `logs/`). Ollama 0.40.25 and its 4 models are
  installed on the Legion; only `qwen2.5:3b` stays loaded.
- `.env` on the Legion has `AGENT_APPS` with vscode, chrome and spotify too, for the "I'm home" scene.

**Already done by hand (2026-12-20):** Tailscale on the Legion and the phone; the firewall rule
(Administrator PowerShell, ports 8000 and 8081, Tailscale only); Expo Go on the phone;
`phone-app` paired; phone tested; demo clip recorded.

**Still to do by hand (owner)**
1. **GitHub (NX-101):** done on 2026-12-27, <https://github.com/imonish/nexus>. The public history is a cleaned copy (without the
   Sprint 1 clip, which shows an old device key). Never push an older history of this project there.
2. **Tailscale on the Yoga (NX-104):** `winget install --id Tailscale.Tailscale -e` (or
   tailscale.com/download/windows), sign in with the same account, then from the Yoga
   `tailscale ping nova`.
3. **The Yoga (NX-405):** follow the checklist in `agents/windows/README.md` (repo outside
   OneDrive, pair `yoga`, `AGENT_HUB_URL=ws://<legion>:8000/ws/agent`, run
   `install_agent_task.ps1`).
4. **On the Legion:** done on 2026-12-27, hub and agent start at logon. `-Uninstall` on both scripts undoes it.
5. **Tracker:** everything is Done, except NX-104 and NX-405 (steps 2–3), NX-902
   (step 7), NX-805 (step 8) and NX-1501 (Docker files written, never built).
6. **Phone battery setting:** Settings → Apps → Nexus → Battery → allow background activity, so
   OnePlus does not stop the 15-minute background task.
7. **Spotify (NX-902), optional:** `.\.venv\Scripts\python.exe scripts\setup\spotify_login.py` shows the steps:
   make a free app on developer.spotify.com, put its Client ID in `.env`, restart the hub, run it again.
8. **Wake word (NX-805), optional:** pair it (`pair_device.py wake --kind app`), put the token in `.env` as
   `WAKE_TOKEN`, run `python -m agents.wake`, and say "Hey Jarvis".
9. **Security (docs/design/security.md):** disable the `python.exe` and `pythonw.exe` firewall rules; decide about moving the project
   out of OneDrive.
10. **Models:** `qwen2.5vl:3b` was replaced (ADR-022) and deleted on 2026-12-23. `qwen3:4b` was too slow and was
    deleted on 2026-12-22 (sections 6 and 7 describe the time
    before); `granite4.2:3b` is worth a try.

If Windows ever shows a "blocked some features of Python" pop-up, its Cancel button makes Block
rules that beat the Allow rule: list the Python rules, read them, remove only the pop-up ones.

**Next: on the phone, try "Take photo" and the home and college log (checklist in `mobile/README.md`).** The rest was tried on 2026-12-27. Ideas for later:
correcting the foods of a meal by hand; one-time reminders; token expiry or
last-used checks; biometrics for the app; sending the process list less often; Alembic migrations when a table must
change; the assistant remembering the question before; trying the Docker files.

## 13. Files, settings and commands

```
CLAUDE.md, README.md, LICENSE (MIT), .gitignore, .env.example, pyproject.toml (pytest + ruff, line length 100)
requirements-agent.txt  pydantic 2.14.4, pydantic-settings 2.16.4, python-dotenv 1.2.4, psutil 7.2.2, websockets 17.4
requirements.txt        -r agent + fastapi 0.168.3, uvicorn[standard] 0.58.0, httpx 0.29.0, sqlmodel 0.0.51, chromadb 1.5.9, pytest 9.2.0, ruff 0.17.8
requirements-ai.txt     -r requirements + faster-whisper 1.2.1, piper-tts 1.9.2, paddleocr 3.8.0, paddlepaddle 3.3.1, openwakeword 0.6.0
hub/      main.py (app, /health, 500 handler), config.py, database.py (tables), schemas.py (API and live-message models)
          devices/   api.py (REST), agents.py (/ws/agent), live.py (/ws/live), protocol.py (agent report), store.py (DB reads/writes),
                     commands.py (send a command, wait for the answer), actions.py (what an action may do), pending.py (waiting
                     confirmations), actions_api.py (their routes), scenes.py
          security/  guard.py (addresses and limits), auth.py (who may do what), tokens.py, joining.py (QR pairing)
          brain/     api.py (/assistant/...), agent, prompt, topics, checks, shortcuts, ollama, devices, music, notes, routines, when
          basket/ (api, store, notes, service, models), life/, nightly/, readers/, reports/, speech/ (engine, replies), spotify/ (auth, player)
mcp_servers/  device/, music/, notes/, routine/, receipt/ and vision/ (in-memory MCP servers)
agents/windows/  collector.py (psutil readings), config.py (AGENT_* settings), agent.py (connect,
          send, answer commands, reconnect, --log-file), actions.py (list/kill/open), __main__.py
agents/wake/     wake word listener (optional): listener.py, config.py (WAKE_* settings), __main__.py
scripts/  run_hub.ps1 (-BindHost, -Port, -Reload), run_agent.ps1
          setup/     install_hub_task.ps1, install_agent_task.ps1, download_models.py, check_models.py, model_checks.py, check_ollama.py, spotify_login.py
          devices/   pair_phone.py, pair_device.py, show_devices.py
          evaluate/  eval_assistant.py (score the brain), eval_receipts.py, eval_meals.py, make_receipts.py, get_meal_photos.py, measure_voice.py (latency)
docs/     progress.md, project-context.md (this file), design/ (architecture, decisions ADR-001 to 027, security), guides/ (setup-tailscale, models),
          results/ (evaluation, retrospective), launch/ (demo-script, linkedin, resume, slide), demo/, images/
Dockerfile, docker-compose.yml, .dockerignore  optional, never started (ADR-024)
tests/    conftest.py, helpers.py, and devices/, security/, brain/, life/, laptop_agent/, setup/ (480 tests)
mobile/   Expo app: app/ (screens), components/, lib/ (api, hub, agent, assistant, store, security),
          __tests__/ (108 jest tests)
data/     eval/assistant.json (162 questions); photos/ and chroma/ (not in git); models/ README only so far
```

**`.env` keys:** HUB_HOST, HUB_PORT, OLLAMA_URL, BRAIN_MODEL, EMBED_MODEL, VISION_MODEL,
WHISPER_MODEL / WHISPER_DEVICE / WHISPER_COMPUTE_TYPE (small, cpu, int8), PIPER_VOICE,
PAIRING_SECRET (owner key), DATABASE_URL (`sqlite:///./data/nexus.db`), STATUS_RETENTION_HOURS (24),
ACTION_CONFIRM_SECONDS (60), COMMAND_TIMEOUT_SECONDS (10), CORS_ORIGINS (empty), LOG_LEVEL; for the agent
AGENT_HUB_URL, AGENT_DEVICE_ID, AGENT_TOKEN, AGENT_INTERVAL_SECONDS (5), AGENT_TOP_PROCESSES
(15), AGENT_RECONNECT_MIN_SECONDS / MAX (1 / 30), AGENT_LOG_LEVEL, AGENT_APPS
(`name=program;...`). Since Days 7 to 9: BRAIN_PRELOAD, BRAIN_TIMEOUT_SECONDS (60), SPEECH_PRELOAD,
ALLOWED_NETWORKS (this laptop and Tailscale), RATE_LIMIT_PER_MINUTE (300), ASSISTANT_LIMIT_PER_MINUTE
(30), WRONG_TOKENS_PER_MINUTE (20), SCENES (`home=vscode,chrome,music`), SPOTIFY_CLIENT_ID,
SPOTIFY_REDIRECT_URI, SPOTIFY_TOKEN_FILE; since Day 11 PHOTOS_FOLDER, NOTES_INDEX; for the wake word WAKE_HUB_URL, WAKE_DEVICE_ID, WAKE_TOKEN,
WAKE_WORD, WAKE_THRESHOLD.

**Commands** (PowerShell, from the project folder):

```powershell
python -m venv .venv                                              # once
.\.venv\Scripts\python.exe -m pip install -r requirements-ai.txt  # hub + AI (requirements.txt: hub only)
.\.venv\Scripts\python.exe -m pytest                              # 480 tests
.\.venv\Scripts\python.exe scripts\evaluate\eval_assistant.py              # score the brain, 162 questions
.\.venv\Scripts\python.exe scripts\evaluate\measure_voice.py               # time a spoken question (hub running)
cd mobile; npm test; npm run typecheck; npx expo start              # phone app (see mobile/README.md)
.\scripts\run_hub.ps1 -BindHost 127.0.0.1                         # hub, this laptop only
.\scripts\run_agent.ps1                                           # agent (second window)
.\.venv\Scripts\python.exe scripts\devices\show_devices.py --watch        # live view (third window)
.\.venv\Scripts\python.exe scripts\setup\check_ollama.py                # quick brain check
.\.venv\Scripts\python.exe scripts\setup\check_models.py                # smoke-test all nine models
```

## 14. Commit history (oldest first)

```
2026-12-19  chore(repo): initial structure (NX-101)
            feat(hub): health endpoint and config (NX-102)
            feat(brain): ollama check script (NX-103)
            docs(network): tailscale setup guide (NX-104)
            docs: architecture and README (NX-105)
            docs(network): review python firewall rules before removing them (NX-104)
            docs(progress): day 1 log
            feat(models): download and smoke-test every AI model (NX-103)
            docs(models): measured speed, GPU memory and VRAM budget (NX-103)
2026-12-20  feat(hub): agent websocket with per-device pairing tokens (NX-203)
            feat(agent): read system status and busiest processes (NX-201, NX-202, NX-205)
            feat(agent): report every 5 s and reconnect when the hub is away (NX-203, NX-204)
            feat(scripts): show every device and its latest status (NX-203)
            docs(agent): setup guide, ADR-003 and ADR-004 (NX-201 to NX-205)
            docs(progress): day 2 log
            feat(scripts): show_devices --watch redraws every 5 s (NX-203)
            docs(progress): legion paired, hub and agent running
            docs: full project context for a new chat (this file)
            docs: complete the project context for a new chat
            feat(hub): sqlite tables for devices, status and audit log (NX-301)
            feat(hub): random device tokens stored hashed, owner key (NX-304)
            feat(hub): rest api, live websocket and error handling (NX-302, NX-303, NX-305)
            docs: day 3 log, ADR-005/006 and project context (NX-301 to NX-305)
            feat(hub): process list and remote actions with confirmation (NX-401, NX-403, NX-404)
            feat(agent): close processes and open allowed apps (NX-402, NX-405)
            docs: day 4 log, ADR-007 and project context (NX-401 to NX-405)
            feat(hub): optional cors for the app's web preview (NX-501)
            feat(mobile): phone app v1 with device cards, task manager and pin (NX-501 to NX-504)
            docs: day 5 log, ADR-008, phone checklist and project context (NX-501 to NX-505)
            docs: sprint 1 demo clip, phone tested over tailscale (NX-503, NX-505)
            docs: session log for days 3 to 5 in the project context
            feat(hub): phone reports, ring command and background report route (NX-601 to NX-604)
            feat(mobile): phone agent with battery, location map and ring (NX-601 to NX-604)
            fix(mobile): load background task modules only in our own build (NX-604)
            docs: day 6 log, ADR-009 and project context (NX-601 to NX-604)
            docs: old phone-app and browser devices unpaired (NX-601 to NX-604)
            feat(mobile): own android build with R8 keep rules for WorkManager (NX-604)
            docs: NX-604 done with our own android build (NX-604)
            feat(mobile): owner's new UI on the real hub, OpenStreetMap map (NX-601 to NX-604)
2026-12-22  Day 6 wrap-up, then Days 7 to 10 on branch `feat/brain`: see `git log`
2026-12-23  Days 11 to 15 on branch `feat/life-tracker`: see `git log`
```

## 15. Small known issues

- pytest shows one warning from Starlette about the `httpx` test client being deprecated in
  favour of `httpx2`. Harmless for now; revisit when test dependencies change.
- The Mermaid diagrams were never rendered locally; check them on GitHub after the first push.
- `tests/devices/test_live.py::test_the_app_gets_a_snapshot_then_every_update_as_it_happens` failed once
  in 75 runs (`CancelledError` in `websocket_connect`): TestClient timing, not hub logic.
- The ring sound uses the media volume; at zero only the vibration works.
- The map was white in the first release app; it draws in the new UI (checked on the phone).
  OpenStreetMap's embed page needs WebGL.
- Background reports have a location only if location sharing is on. The home and college log needs "Allow all the
  time" (ADR-019).
- Gradle's SDK downloader hangs on this network; download SDK zips by hand (mobile/README.md).

## 16. Session log: 2026-12-20, Days 3 to 5 (one Claude Code session)

One long session built Days 3, 4 and 5, which finished **Sprint 1 (the device hub)**. In plain
words: by the end of it, the owner can open an app on his phone, anywhere, see his laptop's
battery and CPU live, open apps on it, and close programs after typing a PIN, and every action
is written to an audit log.

**What was built, day by day**

| Day | Built | Tickets | Commits |
|---|---|---|---|
| 3 | Hub backend: SQLite tables (devices, status, audit log), random device tokens stored hashed, owner key, REST API, live WebSocket `/ws/live`, clear errors | NX-301 to NX-305 | c446bb4, d304135, 91bb6d6, 1ab14e5 |
| 4 | Task manager and remote actions: process list from the agent, close process, open allowed app, confirmation step for risky actions, every step audited, startup-task script | NX-401 to NX-405 (405 waits for the Yoga) | 8c82064, 4c41056, 020fdc6 |
| 5 | Phone app v1 (Expo): connect screen, PIN, live device cards, task manager with Close; hub CORS option for the browser preview; real phone over Tailscale; demo clip | NX-501 to NX-505 | cc939c7, 4179316, 0c15024, 9a7bb22 |

**Numbers at the end:** 143 Python tests and 24 app tests pass; ruff, the TypeScript check and
expo-doctor (20/20) are clean; ADR-005 to ADR-008 written; no secret in git or in any log.

**Done on the real devices (with the owner):**
1. Tailscale installed on the Legion (name `nova`); the phone `oneplus-11`
   (its own Tailscale address) was already on the same account.
2. Firewall rule added in an **Administrator** PowerShell (in a normal window it says "Access is
   denied"): TCP 8000 (hub) and 8081 (app server), from Tailscale addresses only.
3. `phone-app` paired by the owner himself, so only he saw the token.
4. App loaded in Expo Go from `exp://<legion>:8081`; hub address `http://<legion>:8000`.
5. From the phone: Calculator and Notepad opened on the Legion; the hub log shows the requests
   coming from the phone's Tailscale address. The clip stays on the Legion, not in git.

**Problems hit and how they were fixed (good interview stories)**
- *Flaky test (Day 4):* the hub's last audit line when an agent disconnects was sometimes lost,
  because the handler was cancelled mid-write. Fix: `asyncio.shield` around that write.
- *Windows 11 name:* the memory process is `MemCompression`; added to the protected list.
- *Browser "Cannot reach the hub" (Day 5):* the app called `fetch` stored on an object; browsers
  refuse that ("Illegal invocation"). Fix: a small wrapper, plus a test that copies the rule.
- *No refresh in a browser:* pull-to-refresh is phone-only; added a Refresh button.
- *npm install failed* with ECONNRESET (network) and OneDrive file locks; a retry with more
  network retries worked.
- *Test process vanished:* a process started from a short shell call ends with that call; it was
  run as a background task instead.

**Decisions to be able to explain**
- Commands go down the agent's existing WebSocket: no new port, works behind any router (ADR-007).
- Risky actions need two steps (202 + confirm, same caller, 60 s): a mis-tap or a replayed
  request cannot close anything (ADR-007).
- The agent re-checks everything (protected names, its own PID, the PID's name, an app
  allowlist): it does not trust the hub blindly.
- The phone keeps its token in the Android Keystore and sends it only in headers; the PIN is a
  salted hash; 5 wrong tries lock it for 30 s (ADR-008).
- A logon task, not a Windows service, so opened apps appear on the desktop (ADR-007).
- Everything stays in **one project folder** (`OneDrive\Documents\New folder`), as the owner
  asked; the phone app is its `mobile` folder.

**Open after this session:** NX-101 (GitHub push), NX-104 (Tailscale on the Yoga), NX-405
(agent on the Yoga). **Next:** Day 6, the Android agent.
