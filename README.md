# Nexus

**A personal, local-first AI agent hub: one phone app to monitor and control my laptops and
phone, talk to a local LLM by voice, and track daily life, with all AI running on my own GPU.**

> **Status: Day 6 of 15 (Sprint 2 started: the phone reports itself and rings on command).** The laptop agent sends CPU, RAM,
> battery, disk and the busiest processes every 5 seconds, and starts by itself at logon. The
> hub stores devices, status history and an audit log in SQLite, pushes live status over a
> WebSocket, and lets in only paired devices. The **phone app** shows live device cards and a
> task manager per laptop: open an allowed app, or close a process after the hub's confirmation
> step and a PIN; every step is audited. The **Android phone** reports its battery and
> location (shown on a map) and plays a loud alarm when you tap Ring on a laptop. The Assistant, Basket,
> Life and Reports screens show labelled demo data until their day. All AI models
> are installed and tested. See [docs/progress.md](docs/progress.md).

## What it does

- **One dashboard for all my devices:** live battery, CPU, RAM, storage and running apps for
  two Windows laptops and an Android phone.
- **Remote actions with a safety net:** lock, sleep, open or close apps and kill processes
  from the phone; risky actions need a confirmation and everything is audit-logged.
- **Voice commands to a local LLM:** speech is transcribed locally, and a small model decides
  which tool to call through the Model Context Protocol (MCP).
- **Life tracker:** log meals from a photo (vision model + nutrition table) and receipts (OCR),
  with routines, reminders and daily check-ins.
- **Searchable notes:** ask questions about my own notes with local retrieval (RAG).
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
        sec["Security<br/>pairing tokens, confirmations, audit log"]
        db[("SQLite<br/>Postgres later")]
        brain["Brain: qwen2.5:3b via Ollama<br/>always loaded"]
        mcpc["MCP client"]
        basket["Basket queue<br/>+ nightly batch"]
        lagent["Windows agent"]
        subgraph servers["MCP servers: models load on demand"]
            device["device"]
            speech["speech<br/>faster-whisper, Piper"]
            notes["notes<br/>ChromaDB"]
            receipt["receipt<br/>PaddleOCR"]
            vision["vision<br/>small VLM"]
            routine["routine"]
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
    api --> brain
    brain --> mcpc
    mcpc --> servers
    api --> basket
    basket --> servers
```

The key constraint is **6 GB of VRAM**: only the small brain model stays loaded, and specialist
models (speech, vision, OCR) load on demand one at a time. Component-by-component explanation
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
| Vision and OCR | Small vision-language model, PaddleOCR | Meal photos and receipts |
| Notes search | ChromaDB | Local vector store for RAG |
| Phone app | Expo / React Native (TypeScript) | One codebase, fast Android iteration |
| Device agents | Python, psutil, websockets | System stats over one live connection to the hub |
| Network | Tailscale | Private encrypted network, no open router ports |
| Quality | pytest, ruff | Tests and linting |

## Getting started

What works today: the hub (REST API for devices, status, history, the process list, remote
actions with confirmation and the audit log, with Swagger docs at `/docs`; WebSockets
`/ws/agent` for agents and `/ws/live` for apps; SQLite storage), the Windows laptop agent (with
a startup task), the phone app in [mobile/](mobile/README.md) (device cards, task manager,
PIN lock; on Android also the phone agent: battery, location map, Ring), and scripts that install and smoke-test every AI model.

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

To reach the hub from the phone over Tailscale, follow
[docs/setup-tailscale.md](docs/setup-tailscale.md).

## Project layout

```
hub/              FastAPI app, brain, scheduler, database
mcp_servers/      one folder per MCP tool server
agents/windows/   Python laptop agent
mobile/           Expo React Native app (+ Android agent)
models/           model configs only, never weights
data/             nutrition table, evaluation test sets
tests/            pytest tests
docs/             architecture, decisions, progress, setup guides
scripts/          setup and helper scripts
```

## Roadmap

A 15-day build in three sprints.

| Sprint | Days | Theme | Scope |
|--------|------|-------|-------|
| 1 | 1–5 | **Device hub** | Setup, laptop agent, hub backend, task manager and remote actions, mobile app v1 |
| 2 | 6–10 | **Brain and voice** | Android agent, MCP + brain, voice pipeline, scenes and security pass, evaluation |
| 3 | 11–15 | **Life tracker** | Basket and notes RAG, routines and check-ins, vision + OCR + nightly batch, reports and evaluation, launch |

Progress is logged daily in [docs/progress.md](docs/progress.md); design choices are recorded
in [docs/decisions.md](docs/decisions.md).

## License

[MIT](LICENSE)
