# Nexus

**A personal, local-first AI agent hub: one phone app to monitor and control my laptops and
phone, talk to a local LLM by voice, and track daily life, with all AI running on my own GPU.**

> **Status: version 1.0.0. Everything in the 15-day plan is built.**
> I hold the mic in the phone app and say "Is my laptop charging?" or "I'm home". The Legion hears it, a 3B
> model picks the right tool, and Nexus answers aloud in about 3 seconds, without any cloud AI. I photograph a
> receipt or a meal, and the hub reads it at night. Waiting: the second laptop, and a last check of the newest parts on the phone.
> Daily log: [docs/progress.md](docs/progress.md).

![The app: Home in three looks, and asking by voice, with sample data](docs/images/app.jpg)

**Watch it:** [the demo](docs/demo/nexus-demo.mp4), a bit over two minutes, recorded in the browser version with the real models.

**In numbers** (measured, see [docs/evaluation.md](docs/evaluation.md)):

| | |
|---|---|
| Right tool and right answer on 24 questions it had never seen | **22 of 24** on the first try; all 162 test questions after the fixes |
| Thinking time per question | **0.30 s** (`qwen2.5:3b` on the GPU) |
| Spoken question to spoken answer | **3.3 s** |
| Receipts: fields read correctly | **77 of 80**, on receipts I made myself |
| Meal photos: foods found | **64%**, calories 27% off on average: a hint, not a measurement |
| GPU memory | **2.2 GB** all day, at most 5.4 of 6 GB in the nightly batch |
| Automated tests | **463** for the hub and agent, **99** for the app |

## What it does

- **One dashboard for all my devices:** live battery, CPU, RAM, storage and running apps for
  two Windows laptops and an Android phone, in front of a live 3D lion that listens when I hold the mic.
- **Remote actions with a safety net:** open and close apps from the phone, and make a lost phone
  ring; risky actions need a confirmation and everything is audit-logged.
- **Voice commands to a local LLM:** speech is transcribed locally, and a small model decides
  which tool to call through the Model Context Protocol (MCP).
- **Scenes:** "I'm home" opens my work apps and starts the music, by voice or with one tap.
- **Life tracker:** receipts (OCR) and meals (vision model and nutrition table) are read from photos at night, one
  model at a time. Routines with reminders and check-ins, by hand or by voice ("Remind me to drink water every day
  at 8"), and a daily and weekly report.
- **Searchable notes:** type or speak a note, find it by meaning, and ask the assistant about it, with local
  retrieval (RAG).
- **Easy to connect:** scan a QR code on the laptop once, and the phone works from anywhere over Tailscale.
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
            routine["routine"]
            readers["receipt, vision<br/>only in the nightly batch"]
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
| 3D lion | WebGL in a WebView, fully offline | No heavy 3D library ([ADR-025](docs/decisions.md)) |
| Device agents | Python, psutil, websockets | System stats over one live connection to the hub |
| Network | Tailscale | Private encrypted network, no open router ports |
| Quality | pytest, ruff, jest | Tests and linting |
| Packaging | Task Scheduler scripts, Docker Compose (optional) | Starts by itself; can move to another computer |

## Getting started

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
# 10. How good is the assistant? 162 questions on made-up devices, about a minute
.\.venv\Scripts\python.exe scripts\eval_assistant.py

# 11. How long does a spoken question take? Needs the running hub, about a minute
.\.venv\Scripts\python.exe scripts\measure_voice.py

# 12. Optional: Spotify. Without a client id it tells you how to get one
.\.venv\Scripts\python.exe scripts\spotify_login.py
```

To reach the hub from the phone over Tailscale, follow
[docs/setup-tailscale.md](docs/setup-tailscale.md). Then double-click `Pair a phone.cmd` and scan the QR code with the
phone's camera. The hub answers only this laptop and Tailscale
addresses, so nothing works over plain home Wi-Fi; that is on purpose ([docs/security.md](docs/security.md)).

**Start by itself.** To run the hub and the agent at every sign-in, without a window (`-Uninstall` undoes it):

```powershell
.\scripts\install_hub_task.ps1
.\scripts\install_agent_task.ps1
```

**In containers (optional).** `docker-compose.yml` starts the hub and Ollama on a computer with Docker and an NVIDIA
GPU; the steps are at the top of the file. Its settings are tested and every package exists for Linux, but the image
has **not been built yet**: my laptop has no Docker ([ADR-024](docs/decisions.md)).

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

Planned as 15 days in three sprints. What went well and what did not: [docs/retrospective.md](docs/retrospective.md).

| Sprint | Days | Theme | Scope | Status |
|--------|------|-------|-------|--------|
| 1 | 1–5 | **Device hub** | Setup, laptop agent, hub backend, task manager and remote actions, mobile app v1 | Done |
| 2 | 6–10 | **Brain and voice** | Android agent, MCP + brain, voice pipeline, scenes and security pass, evaluation | Done |
| 3 | 11–15 | **Life tracker** | Basket and notes RAG, routines and check-ins, vision + OCR + nightly batch, reports and evaluation, launch | Done |

Older clips: [Sprint 1](docs/demo/sprint1.mp4) on the phone, [Sprint 2](docs/demo/sprint2.mp4) in the browser version. What to
show live in three minutes: [docs/demo-script.md](docs/demo-script.md).

**What I would do next:** correct the foods of a meal by hand, tokens that expire,
an assistant that remembers the question before.

Progress is logged daily in [docs/progress.md](docs/progress.md); design choices are recorded
in [docs/decisions.md](docs/decisions.md).

## Credits

- **Lion:** "Panthera spelaea" by Joanna Kobierska, lion base by Ken Barthelmey, CC BY. Splat version by
  [Three Blocks](https://threejs-blocks.com/license/). Re-lit and animated for Nexus.
- **Font:** Host Grotesk, SIL Open Font License 1.1 ([licence](mobile/assets/fonts/OFL.txt)). **Icons:** Lucide, ISC.

## License

The code: [MIT](LICENSE)
