# Nexus architecture (v0)

Nexus is a hub-and-spoke system. One **hub** on the Legion holds the API, the data and the AI.
Small **agents** on each device report status and run actions. The **phone app** is the remote
control. Everything talks over a private **Tailscale** network, so nothing is exposed to the internet.

## Diagram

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

## Components

**Phone app (Expo / React Native, `mobile/`).** The only screen the owner needs. It shows a
dashboard of all devices, sends remote actions, records voice commands and logs meals, receipts
and notes. It holds no business logic: it calls the hub's REST API and listens on a WebSocket for
live updates. TypeScript and Expo let one person ship an Android app quickly without native code.
It has device cards, a task manager per laptop, and a PIN before an app is closed; the token is
kept in the Android Keystore (SecureStore) and sent only in headers
([ADR-008](decisions.md#adr-008-phone-app-v1-expo-secrets-in-securestore-a-pin-before-every-action)).
Since Day 6 it is the owner's own design; an adapter translates the hub's JSON for its screens,
and features the hub does not have yet show labelled demo data
([ADR-010](decisions.md#adr-010-the-owners-new-app-ui-on-top-of-the-tested-hub-code)).

**Tailscale network.** Every device joins a private WireGuard network tied to one account. The
hub is reachable at a stable name like `http://legion:8000` from anywhere, but only by our own
signed-in devices. No router ports are opened. See [setup-tailscale.md](setup-tailscale.md).

**FastAPI backend (`hub/`).** The centre of the system. REST endpoints handle requests from the
app; WebSockets keep a live connection to each agent so the hub can push commands and receive
status without polling. Pydantic models validate every request and response, and FastAPI
generates interactive API docs at `/docs` for free.

**Security layer.** Three rules from day one. Each device proves who it is with its own
random **pairing token**; the hub stores only its hash, and removing a device cancels its
token at once. `PAIRING_SECRET` is the owner key
([ADR-005](decisions.md#adr-005-random-device-tokens-stored-hashed-in-sqlite)). Risky actions (kill a process, shut down, delete) need an
explicit **confirmation** before they run: since Day 4 the hub answers 202 with an action id,
and only the same caller can confirm it, within 60 s
([ADR-007](decisions.md#adr-007-remote-actions-over-the-agents-websocket-with-a-confirmation-step)).
Every action is written to an **audit log** with who asked, what ran and the result. Tailscale limits who can *reach* the hub;
these rules decide what the hub *trusts*.

**SQLite database.** Since Day 3: the tables `devices` (with token hashes), `status` (every
report, kept 24 h) and `actions_log` (the audit log); later tasks and life-tracker data. The
app gets live updates from the WebSocket `/ws/live`: a snapshot first, then every change as it
happens ([ADR-006](decisions.md#adr-006-status-history-in-sqlite-live-updates-pushed-over-a-websocket)).
SQLite is one file, needs no server and is plenty for one user. Access goes through SQLModel /
SQLAlchemy, so moving to Postgres later is a config change (`DATABASE_URL`), not a rewrite.

**Brain (Ollama + `qwen2.5:3b`).** A small instruct model that stays loaded in VRAM. It turns
natural language ("is the Yoga charging?") into tool calls and short answers. It is chosen to
fit the 6 GB budget with room for one specialist model; see
[ADR-001](decisions.md#adr-001-a-3b-model-as-the-always-loaded-brain).

**MCP client and MCP servers (`mcp_servers/`).** The brain does not touch devices or files
directly. It calls **tools** exposed by MCP servers, using the Model Context Protocol, a standard
way for LLMs to discover and call tools. Each server does one job: `device` (status and actions
through the agents), `speech` (faster-whisper and Piper), `notes` (ChromaDB search for RAG),
`receipt` (PaddleOCR), `vision` (a small vision-language model for meals) and `routine`
(reminders and check-ins). Servers that need a model load it on demand and unload it after use.

**Basket queue and nightly batch.** Heavy, non-urgent AI work (describing meal photos, reading
receipts, summarising the day) goes into a "basket" instead of running immediately. A nightly
job empties the basket one model at a time while the laptop is idle. This keeps the GPU free
during the day and never needs two large models in VRAM together.

**Windows agents (`agents/windows/`).** A small Python process on the Legion and the Yoga. It
keeps one WebSocket open to the hub (`/ws/agent`), signs in with its pairing token, and every
5 seconds reports CPU, RAM, battery, disk and the busiest processes, read with `psutil`. When
the hub goes away, it reconnects by itself
([ADR-003](decisions.md#adr-003-agents-keep-one-websocket-open-to-the-hub)). Since Day 4 it
also answers commands on the same connection: list processes, close one, open an app from its
own `AGENT_APPS` list. The hub decides; the agent still refuses anything unsafe on its own. It
starts at logon through a Task Scheduler task (`scripts/install_agent_task.ps1`).

**Android agent (inside `mobile/`).** The phone also reports its own status (battery, charging,
location) to the hub, so it shows up on the dashboard like the laptops, and it rings when the hub
says so (find a lost phone). It lives inside the Expo app rather than as a separate program: a
device of kind `phone` reports *and* controls with one token. While the app is open it uses
`/ws/agent` like a laptop; a background task (our own app build only) posts a report about every
15 minutes ([ADR-009](decisions.md#adr-009-the-phone-as-a-device-its-own-kind-its-own-reports-ring-and-map)).

## One request, end to end

"Close Chrome on the Yoga", spoken into the phone:

1. The app records audio and sends it to the hub over Tailscale.
2. The `speech` server loads faster-whisper, turns audio into text and unloads.
3. The brain reads the text and decides to call the `device` tool `kill_process(yoga, chrome)`.
4. Killing a process is risky, so the hub asks the phone for confirmation.
5. After "Yes", the hub sends the command to the Yoga agent over its WebSocket.
6. The agent closes Chrome and reports back; the hub writes the audit log entry.
7. The app shows "Chrome closed on Yoga", and Piper can say it out loud.

## VRAM budget (6 GB)

Measured on Day 1 with `nvidia-smi` (details in [models.md](models.md)):

| What | When it is loaded | VRAM |
|------|-------------------|------|
| Windows and open apps | always | 0.9–1.6 GB |
| Brain (`qwen2.5:3b`) | always | 2.1 GB |
| Notes search (`nomic-embed-text`) | on demand; fits beside the brain | 0.4 GB |
| Meal photos (`qwen2.5vl:3b`) | nightly batch; Ollama unloads the brain while it runs | 4.0 GB |
| Speech (faster-whisper, Piper) and OCR (PaddleOCR) | on demand | none: CPU only (ADR-002) |
| Two GPU specialists at once | **never** | n/a |
