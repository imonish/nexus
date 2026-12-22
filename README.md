# Nexus

**A personal, local-first AI agent hub: one phone app to monitor and control my laptops and
phone, talk to a local LLM by voice, and track daily life, with all AI running on my own GPU.**

> **Status: Day 10 of 15. Sprints 1 and 2 are done.**
> I hold the mic in the phone app and say "Is my laptop charging?" or "I'm home". The Legion
> hears it, a 3B model picks the right tool, and Nexus answers aloud in about 3 seconds, without
> any cloud AI. The app shows live cards of my devices, closes programs after a PIN, runs scenes,
> finds and rings my phone, and lists everything that was done.
> Basket, Life and Reports still show labelled demo data: they are Sprint 3.
> Daily log: [docs/progress.md](docs/progress.md).

**In numbers** (measured, see [docs/evaluation.md](docs/evaluation.md)):

| | |
|---|---|
| Right tool and right answer on 24 questions it had never seen | **22 of 24** on the first try; all 126 test questions after the fixes |
| Thinking time per question | **0.30 s** (`qwen2.5:3b` on the GPU) |
| Spoken question to spoken answer | **3.3 s** |
| GPU memory of the brain | **2.2 GB** of 6 GB |
| Automated tests | **284** for the hub and agent, **63** for the app |

## What it does

- **One dashboard for all my devices:** live battery, CPU, RAM, storage and running apps for
  two Windows laptops and an Android phone.
- **Remote actions with a safety net:** open and close apps from the phone, and make a lost phone
  ring; risky actions need a confirmation and everything is audit-logged.
- **Voice commands to a local LLM:** speech is transcribed locally, and a small model decides
  which tool to call through the Model Context Protocol (MCP).
- **Scenes:** "I'm home" opens my work apps and starts the music, by voice or with one tap.
- **Life tracker:** receipts (OCR) and meals (vision model + nutrition table) are read from photos at night, one model
  at a time. Routines with reminders and check-ins, and a daily and weekly report.
- **Searchable notes:** type or speak a note, find it by meaning, and ask the assistant about it, with local
  retrieval (RAG).
- **Private by design:** no paid APIs, no cloud AI, data stays on my devices, and devices talk
  only over a private Tailscale network.

## Architecture

```mermaid
flowchart TB
    subgraph phone["Android phone"]
        app["Nexus app<br/>Expo / React Native"]
        aagent["Android agent"]
    end

    subgraph legion["Hub: Lenovo Legion, RTX 3060 6 GB"]
        api["FastAPI backend<br/>REST + WebSockets"]
        sec["Security<br/>private addresses only, limits,<br/>pairing tokens, confirmations, audit log"]
        db[("SQLite<br/>Postgres later")]
        brain["Brain: qwen2.5:3b via Ollama<br/>always loaded"]
        mcpc["MCP client"]
        basket["Basket queue<br/>+ nightly batch"]
        lagent["Windows agent"]
        voice["Speech, on the CPU<br/>faster-whisper, Piper"]
        subgraph servers["MCP servers"]
            device["device"]
            music["music<br/>Spotify, optional"]
            notes["notes<br/>ChromaDB search"]
            later["Sprint 3: receipt,<br/>vision, routine<br/>models load on demand"]
        end
    end

    subgraph yoga["Lenovo Yoga"]
        yagent["Windows agent"]
    end

    app <-->|"Tailscale"| api
    aagent <-->|"Tailscale"| api
    yagent <-->|"Tailscale"| api
    lagent <--> api
    api --- sec
    api --> db
    api --> voice
    api --> brain
    brain --> mcpc
    mcpc --> servers
    api --> basket
    basket --> servers
```

The key constraint is **6 GB of VRAM**: only the small brain model stays loaded. Speech runs on the
CPU, and heavy models (vision) load on demand, one at a time. Component-by-component explanation
and an end-to-end request walkthrough: [docs/architecture.md](docs/architecture.md).

## Tech stack

| Area | Technology | Why |
|------|------------|-----|
| Hub API | FastAPI, Uvicorn, Pydantic v2 | Typed, async, automatic API docs |
| Config | pydantic-settings + `.env` | One typed source of settings, secrets stay out of git |
| Database | SQLite via SQLModel / SQLAlchemy | Zero setup; Postgres later by changing one URL |
| Brain | Ollama + `qwen2.5:3b` | Free, local, fits 6 GB with room for one specialist |
| Tools | MCP Python SDK | Standard protocol for LLM tool calling |
| Speech | faster-whisper, Piper | Fast local speech-to-text and text-to-speech |
| Music | Spotify Web API with PKCE (optional) | Play, pause and search by voice; no secret to store |
| Vision and OCR | Small vision-language model, PaddleOCR | Meal photos and receipts |
| Notes search | ChromaDB | Local vector store for RAG |
| Phone app | Expo / React Native (TypeScript) | One codebase, fast Android iteration |
| Device agents | Python, psutil, websockets | System stats over one live connection to the hub |
| Network | Tailscale | Private encrypted network, no open router ports |
| Quality | pytest, ruff | Tests and linting |

## Getting started

What works today: the hub (REST API with Swagger docs at `/docs`, live updates over WebSockets,
SQLite storage), the assistant (typed and spoken), scenes, the Windows laptop agent (with a startup
task), the phone app in [mobile/](mobile/README.md), and scripts that install and smoke-test every
AI model.

**Prerequisites:** Windows, Python 3.11+, Git, [Ollama](https://ollama.com/download).
Node.js (for the phone app, see [mobile/README.md](mobile/README.md)).

Clone the repo to a **short path** such as `C:\dev\nexus`. Some AI packages (onnxruntime,
PaddleOCR) fail to load their DLLs when the full path passes Windows' 260-character limit.
Then, from the repo root in PowerShell:

```powershell
# 1. Python environment
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt

# 2. Config (edit .env afterwards; never commit it)
Copy-Item .env.example .env

# 3. Tests
.\.venv\Scripts\python.exe -m pytest

# 4. Start the hub, then open http://localhost:8000/health
.\scripts\run_hub.ps1
```

Put a long random `PAIRING_SECRET` in `.env`: it is the owner key for the API docs and
`show_devices.py`. Then, in a second PowerShell window, connect this laptop's agent (the full
steps, also for the Yoga, are in [agents/windows/README.md](agents/windows/README.md)):

```powershell
# 5. Pair this laptop, and copy the two lines it prints into .env (shown only once)
.\.venv\Scripts\python.exe scripts\pair_device.py legion

# 6. Start the agent; it sends a status report every 5 seconds
.\scripts\run_agent.ps1

# 7. In a third window: what the hub receives, redrawn every 5 seconds (Ctrl+C stops)
.\.venv\Scripts\python.exe scripts\show_devices.py --watch
```

On the hub laptop, install the AI models (about 10 GB in total; the list and the measured
VRAM use are in [docs/models.md](docs/models.md)). Ollama must be running:

```powershell
# 8. Model runtimes (speech, OCR, wake word), then the model weights
.\.venv\Scripts\python.exe -m pip install -r requirements-ai.txt
.\.venv\Scripts\python.exe scripts\download_models.py

# 9. Smoke-test every model: time, VRAM, pass/fail
.\.venv\Scripts\python.exe scripts\check_models.py

# Quick check of just the brain: reply, response time, tokens/s
.\.venv\Scripts\python.exe scripts\check_ollama.py
```

Restart the hub, and ask it something:

```powershell
# 10. How good is the assistant? 126 questions on made-up devices, about half a minute
.\.venv\Scripts\python.exe scripts\eval_assistant.py

# 11. How long does a spoken question take? Needs the running hub, about a minute
.\.venv\Scripts\python.exe scripts\measure_voice.py

# 12. Optional: Spotify. Without a client id it tells you how to get one
.\.venv\Scripts\python.exe scripts\spotify_login.py
```

To reach the hub from the phone over Tailscale, follow
[docs/setup-tailscale.md](docs/setup-tailscale.md). The hub answers only this laptop and Tailscale
addresses, so nothing works over plain home Wi-Fi; that is on purpose ([docs/security.md](docs/security.md)).

## Project layout

```
hub/              FastAPI app, brain, speech, security, database
mcp_servers/      one folder per MCP tool server
agents/windows/   Python laptop agent
agents/wake/      wake word listener for the Legion (optional)
mobile/           Expo React Native app (+ Android agent)
models/           model configs only, never weights
data/             nutrition table, evaluation test sets
tests/            pytest tests
docs/             architecture, decisions, evaluation, security, progress, setup guides
scripts/          setup and helper scripts
```

## Roadmap

A 15-day build in three sprints.

| Sprint | Days | Theme | Scope | Status |
|--------|------|-------|-------|--------|
| 1 | 1–5 | **Device hub** | Setup, laptop agent, hub backend, task manager and remote actions, mobile app v1 | Done |
| 2 | 6–10 | **Brain and voice** | Android agent, MCP + brain, voice pipeline, scenes and security pass, evaluation | Done |
| 3 | 11–15 | **Life tracker** | Basket and notes RAG, routines and check-ins, vision + OCR + nightly batch, reports and evaluation, launch | In progress |

Progress is logged daily in [docs/progress.md](docs/progress.md); design choices are recorded
in [docs/decisions.md](docs/decisions.md).

## License

[MIT](LICENSE)
