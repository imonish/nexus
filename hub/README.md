# hub/

The central FastAPI service that runs on the Legion. Everything else talks to it. One folder per job:

| Folder | In one line |
|--------|-------------|
| [`devices/`](#devices) | Laptops and phones: live status, remote actions, scenes |
| [`security/`](#security) | Who may talk to the hub, and pairing by QR code |
| [`brain/`](#the-other-folders) | The assistant: question, tools, answer |
| [`speech/`](#the-other-folders) | Hearing and speaking |
| [`basket/`](#the-other-folders) | Photos, receipts and notes |
| [`readers/`](#the-other-folders) | Computer vision: a photo becomes data |
| [`nightly/`](#the-other-folders) | The batch that reads the photos at night |
| [`life/`](#the-other-folders) | Routines, check-ins, sleep, places |
| [`reports/`](#the-other-folders) | The day and the week in numbers and one sentence |
| [`spotify/`](#the-other-folders) | Music, optional |

Most folders look the same inside: `api.py` has the web routes, `models.py` the shapes of the data, `store.py` the database.

## Start here

| File | What it does | Ticket |
|------|--------------|--------|
| `main.py` | Builds the app: routers, start-up (database, models), size limits, the catch-all error handler | NX-305 |
| `config.py` | The only place settings are read from `.env` | NX-102 |
| `database.py` | The SQLite tables: `devices`, `status`, `phone_status`, `actions_log`, `basket`, `routines`, `checkins`, `place_events`, `sleep`, `batch_runs`, `summaries` | NX-301, NX-601, NX-1101, NX-1201, NX-1305, NX-1401 |
| `schemas.py` | Request, response and live-message models | |

## devices/

| File | What it does | Ticket |
|------|--------------|--------|
| `api.py` | REST: pair and remove devices, latest status, history, audit log, `GET /me` | NX-302 |
| `agents.py` | WebSocket `/ws/agent` (laptops and phones send reports) and `POST /agent/report` (one report, for the phone's background task) | NX-203, NX-604 |
| `protocol.py` | The reports agents send (`StatusReport` for laptops, `PhoneReport` for phones) and the commands they get | NX-203, NX-601 |
| `live.py` | WebSocket `/ws/live`: pushes live status to the phone app | NX-303 |
| `store.py` | Reads and writes the tables for devices, status and the audit log | NX-301 |
| `commands.py` | Sends a command to an agent over its WebSocket and waits for the answer | NX-401, NX-402 |
| `actions.py` | What an action may do and to which kind of device; runs it or asks for a confirmation; writes the audit log | NX-401 to NX-404, NX-603 |
| `pending.py` | The actions that wait for a confirmation (60 s, same caller, once) | NX-403 |
| `actions_api.py` | REST: process list, start, confirm and cancel an action, `GET /scenes` | NX-401 to NX-404, NX-901 |
| `scenes.py` | Reads `SCENES` and runs a scene's steps | NX-901 |

## security/

| File | What it does | Ticket |
|------|--------------|--------|
| `guard.py` | Looks at every request first: is the address allowed, is it asking too often? | NX-903, NX-904 |
| `auth.py` | Who is asking (owner, laptop, phone or app) and what each may do | NX-304 |
| `tokens.py` | Random device tokens, their hashes, the owner key | NX-304 |
| `joining.py` | Pair a phone by scanning a QR code: a code that works once, for 10 minutes ([ADR-026](../docs/design/decisions.md)) | |

## The other folders

| Folder | What is in it | Ticket |
|--------|---------------|--------|
| `brain/` | `api.py` (ask by text or voice, fetch the spoken answer), `agent.py` (question, tools, answer), `prompt.py`, `ollama.py` (the model), `devices.py`, `music.py` and `notes.py` (what the tools may use), and the small rules in `topics.py`, `checks.py`, `shortcuts.py` | NX-702 to NX-704, NX-1003 |
| `speech/` | faster-whisper hears, Piper speaks, both on the CPU | NX-802, NX-803 |
| `basket/` | Photos, receipts and notes: `api.py` (REST), `store.py` (rows and photo files), `notes.py` (search by meaning with ChromaDB), `service.py`, `models.py` | NX-1101, NX-1103, NX-1104 |
| `readers/` | A photo becomes data: `ocr.py` (PaddleOCR in its own process), `receipts.py`, `meals.py`, `nutrition.py` (calorie range) | NX-1301 to NX-1303 |
| `nightly/` | The batch: `batch.py` (one model at a time), `schedule.py` (02:00), `vram.py` (GPU memory) | NX-1304, NX-1305 |
| `life/` | Routines, check-ins, sleep, and leaving home or reaching college | NX-1201, NX-1203, NX-1204 |
| `reports/` | `facts.py` counts, `words.py` lets the brain write the sentence and checks it | NX-1401, NX-1402 |
| `spotify/` | Sign-in and player, optional | NX-902 |

Run it with `scripts/run_hub.ps1`; API docs at <http://localhost:8000/docs>.
