# Nexus: full project context (for a new Claude chat)

> **For Claude:** this file is the complete hand-over of the Nexus project as of **2026-12-20,
> end of Day 2 of 15**. Read all of it before answering. The owner prefers **plain, simple
> English with little jargon**, PowerShell commands, and a short "why" for each choice so he can
> explain it in interviews. Never print or ask for secrets (`PAIRING_SECRET`, device tokens).

---

## 1. What we are building

**Nexus** is a personal, local-first AI agent hub. One phone app lets the owner, from anywhere:

- **watch and control his devices**: two Windows laptops and an Android phone (battery, CPU,
  RAM, disk, running apps; later: lock, sleep, open/close apps, kill processes, shut down);
- **give voice commands** to a small local AI model (LLM) that picks the right tool to call;
- **track daily life**: meals (from a photo), receipts (OCR), routines, reminders, check-ins,
  and searchable notes (RAG).

All AI runs **on the owner's own laptop GPU through Ollama**. No paid APIs, no cloud AI, data
stays on his devices. Devices talk only over a **private Tailscale network** (never open router
ports). It is a **15-day sprint** and a **placement portfolio project for an AI Engineer role**,
so code quality, structure, tests and documentation matter.

```
Phone app (Expo)  ──►  HUB on the Legion laptop  ◄──  small "agent" program on each laptop
                          │  FastAPI + WebSockets, SQLite, security (tokens, confirmations, audit log)
                          ├── Brain: qwen2.5:3b in Ollama (always loaded)
                          ├── MCP servers: device, speech, notes, receipt, vision, routine
                          └── Basket queue + nightly batch (photos, receipts)
```

## 2. The owner and his hardware

- Final-year B.Sc. Data Analytics student, learning to be an AI Engineer.
- **Hub machine: Lenovo Legion**, Windows 11, RTX 3060 laptop GPU with **6 GB VRAM**, 16 CPU
  threads, ~14 GB RAM. Runs the hub, Ollama and all AI models. Device name in Nexus: `legion`.
- **Lenovo Yoga**, Windows: runs only the laptop agent. Device name: `yoga`.
- **Android phone** (OnePlus / Samsung): will run the Expo app (and later an Android agent).
- Shell: **Windows PowerShell**.

## 3. Rules (from CLAUDE.md, the project's instruction file)

**Tech stack (do not swap without asking):** Python 3.11+, FastAPI, Uvicorn, Pydantic v2,
psutil, SQLite (SQLModel or SQLAlchemy), pytest · Ollama with a 3B–4B model as the brain
(default `qwen2.5:3b`) · MCP Python SDK · faster-whisper (speech to text), Piper (text to
speech) · PaddleOCR (receipts), a small vision-language model (meals), ChromaDB (notes RAG) ·
Expo / React Native (TypeScript) · Tailscale (RustDesk only if remote screen is needed).

**Hard constraints:**
1. **6 GB VRAM.** Only the brain stays loaded. Specialist models load on demand and unload after
   use (Ollama `keep_alive`). Never design something that needs two large models in VRAM at once.
2. **Security first.** Every device authenticates with a pairing token. Risky actions (kill
   process, shutdown, delete) need an explicit confirmation. Every action goes into an audit log.
   No secrets in code or git: use `.env`, keep `.env.example` up to date.
3. **Local-first.** No paid APIs; optional cloud keys stay optional.
4. **Out of scope:** iPad/iOS control, vehicles, headphones/earbuds, an always-on camera, a real
   operating system, our own screen streaming.

**Coding conventions:** type hints everywhere; Pydantic models for every request and response;
small modules (no file over ~300 lines without a reason); every feature gets at least one pytest
test; `logging`, not `print`, outside quick scripts; config from environment variables loaded in
one `config.py`; commit messages `type(scope): message (NX-xxx)`, e.g.
`feat(agent): read battery status (NX-201)`.

**Working with the owner:** explain choices briefly in simple English; before installing
system-level software or changing anything outside the repo, list the command and ask; steps
only he can do (installing Tailscale, signing in to accounts) go in a clear checklist; at the
end of each day update `docs/progress.md` (done, blocked, ticket IDs). He keeps a ticket tracker:
tickets are marked Done only when the work really exists and is verified.

## 4. Sprint plan (15 days)

| Sprint | Days | Theme | Scope | Status |
|---|---|---|---|---|
| 1 | 1–5 | Device hub | Day 1 setup · Day 2 laptop agent · Day 3 hub backend (database) · Day 4 task manager and remote actions · Day 5 mobile app v1 | Days 1–2 done |
| 2 | 6–10 | Brain and voice | Android agent, MCP + brain, voice pipeline, scenes and security pass (Day 9), evaluation (Day 10) | – |
| 3 | 11–15 | Life tracker | Basket and notes RAG, routines and check-ins, vision + OCR + nightly batch, reports and evaluation, launch (Docker compose on Day 15) | – |

---

## 5. Day 1 (2026-12-19): kickoff and environment setup

**Goal:** a clean repo, Python and Node ready, Ollama answering from Python, all devices on
Tailscale. Budget about 5.5 h.

| Ticket | What the brief asked | Result |
|---|---|---|
| NX-101 Repo and folders | Folder structure with a README in each folder; `.gitignore` (node_modules, .env, *.db, *.gguf/*.bin/*.safetensors, __pycache__, .venv); `.env.example`; MIT LICENSE; first commit; commands to create the GitHub repo `nexus` and push | ✅ All done locally. ❌ **GitHub repo not created yet** (owner; the `gh` CLI is not installed) |
| NX-102 Python and Node | Check versions; `.venv` + pinned `requirements.txt`; `hub/config.py` with pydantic-settings; `GET /health` → `{"status":"ok","service":"nexus-hub","version":"0.1.0"}`; `tests/test_health.py`; confirm Expo works | ✅ Python 3.11.9, Node 26.13.0, npm 11.20.0, Git 2.56.0; `npx create-expo-app@latest --help` works (the app itself comes on Day 5) |
| NX-103 Ollama and the brain | Install Ollama, pull `qwen2.5:3b`, `scripts/check_ollama.py` (reply, response time, model name, clear error if Ollama is down), ADR on why 3B | ✅ Ollama 0.40.24. Warm reply 0.23 s at 128 tokens/s; 2.1 GB VRAM; load 3.7 s. ADR-001 |
| NX-104 Tailscale | `docs/setup-tailscale.md` checklist (install on 3 devices, find IPs/MagicDNS names, ping from the Yoga, open `/health` from the phone, firewall rule for port 8000 on the Tailscale interface only, why not port forwarding); `scripts/run_hub.ps1` | ✅ Guide and script done. ❌ **Tailscale not installed on any device yet** (owner) |
| NX-105 Docs | `docs/architecture.md` (Mermaid + a paragraph per component); README (pitch, features, diagram, stack table, getting started, roadmap, status) | ✅ Done |

**Extra on Day 1: all nine AI models installed and smoke-tested (~10 GB).** Scripts
`scripts/download_models.py`, `scripts/check_models.py`, `scripts/model_checks.py`; details in
`docs/models.md`.

| Job | Model | Where it runs |
|---|---|---|
| Brain (always loaded) | `qwen2.5:3b` (Ollama) | GPU, 2.1 GB VRAM |
| Backup brain | `qwen3:4b` (Ollama) | GPU, 3.1 GB, 91 tok/s, but "thinks" ~5.5 s before answering |
| Notes search (embeddings) | `nomic-embed-text` (Ollama) | GPU, fits next to the brain |
| Meal photos | `qwen2.5vl:3b` (Ollama) | GPU, really 4.0 GB: **cannot share the GPU with the brain** |
| Backup vision | `moondream` (Ollama) | GPU, fits next to the brain |
| Speech to text | faster-whisper `small`, int8 | CPU, ~2.0 s for a 3 s sentence |
| Text to speech | Piper `en_US-lessac-medium` | CPU, 0.13–0.23 s per sentence |
| Receipt OCR | PaddleOCR 3.8.0 (PP-OCRv6 medium) + PaddlePaddle 3.3.1 CPU | CPU, ~3.1 s per receipt; `enable_mkldnn=False` because oneDNN crashed |
| Wake word (optional, Day 8) | openWakeWord 0.6.0 | CPU |

**Main finding:** Windows uses ~1 GB of VRAM; brain (2.1 GB) + `qwen2.5vl:3b` (4.0 GB) do not
fit together, so Ollama swaps them (~3 s for the brain to come back). **Meal photos and
receipts therefore go to the nightly batch.** ADR-002: speech and OCR run on the CPU.

Day 1 checks: 17 tests passed, ruff clean, `/health` worked. Definition of done: 4 of 6 ticked;
open: GitHub push, and `/health` from the phone over Tailscale.

## 6. Day 2 (2026-12-20): Windows laptop agent

| Ticket | Result |
|---|---|
| NX-201 Battery, charging, CPU, RAM, uptime | ✅ `agents/windows/collector.py` (+ disk and computer name). psutil cannot tell "charging" from "plugged in and full", so the field is `plugged_in` |
| NX-202 Running processes | ✅ Name, PID, CPU (share of the whole CPU, like Task Manager), memory; sends the total count and the 15 busiest |
| NX-203 Status JSON to the hub every 5 s | ✅ WebSocket `/ws/agent`; message models in `hub/protocol.py`; per-device tokens; `GET /devices`; `scripts/show_devices.py` (`--watch` redraws every 5 s) |
| NX-204 Auto-reconnect | ✅ Waits ~1, 2, 4 … max 30 s between tries; stops with a clear message if the hub refuses the token |
| NX-205 Collector unit tests | ✅ 12 tests; 60 new tests on Day 2, **77 in total**, all pass; ruff clean |

**How it works**
- The agent keeps **one WebSocket** open to the hub and sends a `StatusReport` every 5 s
  (start to start). The hub will send commands down the same connection from Day 4 (ADR-003).
- **Pairing tokens (ADR-004):** token = `HMAC-SHA256(PAIRING_SECRET, "nexus-device-token:v1:<device>")`.
  Sent in headers `Authorization: Bearer <token>` and `X-Nexus-Device: <device>`, never in the
  URL. The hub re-makes it and compares with `hmac.compare_digest`. Bad token → WebSocket
  refused (HTTP 403), `GET /devices` → 401. The secret must be ≥ 32 characters and not the
  example value, or every device is refused. Device names match `^[a-z0-9][a-z0-9-]{0,31}$`.
  `scripts/pair_device.py <name>` prints the two `.env` lines for a device.
- **StatusReport JSON:** `type:"status"`, `collected_at`, `system` {hostname, cpu_percent,
  cpu_count, ram_total_mb, ram_used_mb, ram_percent, disk_total_gb, disk_used_gb, disk_percent,
  uptime_seconds, battery {percent, plugged_in, minutes_left} or null}, `process_count`,
  `top_processes` [{pid, name, cpu_percent, memory_mb}]. About 1.4 KB.
- **Hub endpoints:** `GET /health` (open), `GET /devices` (token needed; list of
  {device_id, online, last_seen, status}), `WS /ws/agent`. The hub keeps only the latest report
  per device, **in memory** (database comes on Day 3).

**Bugs found and fixed:** (1) first report said CPU 0%: psutil remembers CPU readings per thread,
so the collector measures CPU between its own readings; (2) the token would have shown in DEBUG
logs via the websockets library, so the agent keeps that logger at INFO (tested); (3) reports
drifted to 5.4 s, now scheduled start to start.

**Measured:** reading ~0.44 s (Windows blocks direct access to ~151 of ~265 processes); agent
cost 0.53% of the CPU and 39 MB RAM; hub starts in 1.7 s; reconnect 0.7 s after the hub returns;
hub marks a killed agent offline in 0.2 s; no secret in any log. The Yoga setup was rehearsed
with only `requirements-agent.txt` (5 packages, 36 MB).

**Warning:** never start uvicorn with `--log-level debug` where logs are kept: it prints tokens.

## 7. Where things stand now (2026-12-20)

- **Location:** the project was moved to `OneDrive\Documents\New folder` on the Legion.
  Git history was copied back after the move: **17 commits, local only, no GitHub remote**.
- **`.env`** exists there with a real random `PAIRING_SECRET`; the Legion is paired as `legion`.
  Git ignores `.env`. Note: OneDrive uploads it to the owner's OneDrive.
- **`.venv` (Python environment) is NOT in the new folder yet.** Recreate it before running
  anything (about 1.3 GB with the AI packages; OneDrive will sync it unless it is kept outside).
- Nothing is running. Ollama 0.40.24 and its 5 models are installed on the Legion.

**Still to do by hand (owner):**
1. Create an empty GitHub repo `nexus` (no README/licence/.gitignore), then
   `git remote add origin https://github.com/<username>/nexus.git` and `git push -u origin main`.
2. Install Tailscale on the Legion, Yoga and phone (same account) + the firewall rule:
   `docs/setup-tailscale.md`.
3. Open `http://<legion-tailscale-name>:8000/health` on the phone.
4. Tracker: NX-102, NX-103, NX-105, NX-201–NX-205 Done; NX-101 and NX-104 stay open until 1–3.

**Next: Day 3, hub backend:** keep devices, their status history and the audit log in SQLite
instead of memory. Later ideas: random per-device tokens stored hashed in the database with a
"remove device" button; a log filter hiding tokens (Day 9); send the process list less often.

## 8. Files in the repo

```
CLAUDE.md, README.md, LICENSE (MIT), .gitignore, .env.example, pyproject.toml (pytest + ruff, line length 100)
requirements-agent.txt  pydantic 2.14.4, pydantic-settings 2.16.4, python-dotenv 1.2.4, psutil 7.2.2, websockets 17.4
requirements.txt        -r agent + fastapi 0.168.3, uvicorn[standard] 0.58.0, httpx 0.29.0, pytest 9.2.0, ruff 0.17.8
requirements-ai.txt     -r requirements + faster-whisper 1.2.1, piper-tts 1.9.2, paddleocr 3.8.0, paddlepaddle 3.3.1, openwakeword 0.6.0
hub/      config.py (settings from .env), main.py (app, /health), protocol.py (message models),
          security.py (tokens), devices.py (registry, /ws/agent, /devices)
agents/windows/  collector.py (psutil readings), config.py (AGENT_* settings), agent.py (connect,
          send, reconnect), __main__.py (python -m agents.windows)
scripts/  run_hub.ps1 (-BindHost, -Port, -Reload), run_agent.ps1, pair_device.py, show_devices.py,
          check_ollama.py, download_models.py, check_models.py, model_checks.py
docs/     architecture.md, decisions.md (ADR-001 to 004), models.md, progress.md,
          setup-tailscale.md, project-context.md (this file)
tests/    conftest.py + 12 test files (77 tests)
data/, models/, mcp_servers/, mobile/   README only so far
```

**`.env` keys:** HUB_HOST, HUB_PORT, OLLAMA_URL (`http://127.0.0.1:11434`; not `localhost`, which
adds ~2 s on Windows), BRAIN_MODEL, EMBED_MODEL, VISION_MODEL, WHISPER_MODEL/DEVICE/COMPUTE_TYPE,
PIPER_VOICE, PAIRING_SECRET, DATABASE_URL (`sqlite:///./data/nexus.db`), LOG_LEVEL, and for the
agent AGENT_HUB_URL, AGENT_DEVICE_ID, AGENT_TOKEN, AGENT_INTERVAL_SECONDS (5),
AGENT_TOP_PROCESSES (15), AGENT_RECONNECT_MIN/MAX_SECONDS (1/30), AGENT_LOG_LEVEL.

## 9. Commands (PowerShell, from the project folder)

```powershell
python -m venv .venv                                              # once
.\.venv\Scripts\python.exe -m pip install -r requirements-ai.txt  # hub + AI (or requirements.txt)
.\.venv\Scripts\python.exe -m pytest                              # 77 tests
.\scripts\run_hub.ps1 -BindHost 127.0.0.1                         # hub, this laptop only
.\scripts\run_agent.ps1                                           # agent (2nd window)
.\.venv\Scripts\python.exe scripts\show_devices.py --watch        # live view (3rd window)
.\.venv\Scripts\python.exe scripts\check_ollama.py                # brain check
```

After Tailscale is set up, start the hub with plain `.\scripts\run_hub.ps1` (0.0.0.0:8000).
