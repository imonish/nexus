# Nexus: project context for Claude Code

**Setting Nexus up on a new computer, or just want to run it? Follow [AGENTS.md](AGENTS.md).** The rest of this
file is for working on Nexus together with its owner.

## What we are building

Nexus is a personal, local-first AI agent hub. One phone app lets the owner, from anywhere,
monitor and control his laptops and Android phone, give voice commands to a local LLM, and
track daily life (meals, receipts, routines, notes).

All AI runs locally on the owner's Lenovo Legion laptop (RTX 3060, 6 GB VRAM) through Ollama.
No paid cloud APIs. Data stays on the owner's devices.

This is a 15-day sprint project and a placement portfolio project for an AI Engineer role, so
code quality, clear structure, tests and documentation matter.

## Hardware and environment

- **Hub machine:** Lenovo Legion, Windows, RTX 3060 (6 GB VRAM). Runs the hub, Ollama and the AI models.
- **Second laptop:** Lenovo Yoga, Windows. Runs only the laptop agent.
- **Phone:** Android (OnePlus / Samsung). Runs the Expo app.
- **Network:** all devices join a private Tailscale network. Never open router ports.
- **Shell:** Windows PowerShell. Give commands for PowerShell, not bash, unless told otherwise.

## Architecture

```
Phone app (React Native / Expo)
        │  Tailscale private network
        ▼
HUB on Legion
  ├── FastAPI backend + WebSockets         (hub/)
  ├── SQLite database (Postgres later)
  ├── Brain: small LLM via Ollama, always loaded
  ├── MCP client → MCP servers             (mcp_servers/)
  │     device, speech, notes, receipt, vision, routine
  ├── Basket queue + nightly batch processor
  └── Security: pairing tokens, confirmations, audit log
        ▲
Laptop agents (Python, agents/windows/)    Android agent (inside mobile/)
```

## Repo layout

```
nexus/
├── hub/              FastAPI app, brain, scheduler, database
├── mcp_servers/      one folder per MCP server
├── agents/windows/   Python laptop agent
├── mobile/           Expo React Native app
├── models/           model configs only (never model weights)
├── data/             nutrition table, evaluation test sets
├── tests/            pytest tests
├── docs/             architecture diagram, decisions, evaluation results
├── scripts/          setup and helper scripts
├── .env.example      every config key, with dummy values
├── docker-compose.yml   (added on Day 15)
└── README.md
```

## Tech stack (do not swap without asking)

- Python 3.11+, FastAPI, Uvicorn, Pydantic v2, psutil, SQLite (via SQLModel or SQLAlchemy), pytest
- Ollama with a 3B–4B instruct model as the brain (default `qwen2.5:3b`)
- MCP Python SDK for tool servers
- faster-whisper (speech to text), Piper (text to speech)
- PaddleOCR (receipts), a small vision-language model (meals), ChromaDB (notes RAG)
- Expo / React Native (TypeScript) for the phone app
- Tailscale for networking, RustDesk only if remote screen is needed

## Hard constraints

1. **6 GB VRAM.** Only the brain model stays loaded. Specialist models load on demand and unload
   after use (Ollama `keep_alive`). Never design something that needs two large models in VRAM at once.
2. **Security first.** Every device must authenticate with a pairing token. Risky actions (kill
   process, shutdown, delete) need an explicit confirmation step. Every action goes into an audit
   log. No secrets in code or git: use `.env`, and keep `.env.example` up to date.
3. **Local-first.** No paid APIs. Optional cloud keys must stay optional.
4. **Out of scope:** iPad/iOS control, vehicles, headphones/earbuds control, an always-on camera,
   building a real operating system, our own screen streaming.

## Coding conventions

- Type hints everywhere. Pydantic models for every request and response.
- Small modules with clear names. No file over ~300 lines without a reason.
- Every feature gets at least one pytest test.
- Log with Python's `logging`, not `print`, outside quick scripts.
- Config comes from environment variables loaded in one `config.py`.
- Commit messages follow `type(scope): message`, e.g. `feat(agent): read battery status`.
  Mention the ticket ID (NX-xxx) when there is one.

## How to work with the owner

- He is a final-year B.Sc. Data Analytics student learning to be an AI Engineer. Explain briefly
  why you chose something, in simple English, so he can explain it in interviews.
- Before installing system-level software or changing anything outside the repo, list the command and ask.
- Some steps can only be done by hand (installing Tailscale on the phone, signing in to accounts).
  Write those as a clear checklist for him instead of trying to do them.
- At the end of each day, update `docs/progress.md` with what was done, what is blocked, and the ticket IDs.

## Sprint plan (15 days)

- **Sprint 1, Days 1–5: Device hub.** Setup, laptop agent, hub backend, task manager and remote actions, mobile app v1.
- **Sprint 2, Days 6–10: Brain and voice.** Android agent, MCP + brain, voice pipeline, scenes and security pass, evaluation.
- **Sprint 3, Days 11–15: Life tracker.** Basket and notes RAG, routines and check-ins, vision + OCR + nightly batch, reports and evaluation, launch.
