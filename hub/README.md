# hub/

The central FastAPI service that runs on the Legion. Everything else talks to it.

| File | What it does | Ticket |
|------|--------------|--------|
| `main.py` | Builds the app: routers, database start-up, the catch-all error handler | NX-305 |
| `config.py` | The only place settings are read from `.env` | NX-102 |
| `database.py` | The SQLite tables: `devices`, `status`, `actions_log` | NX-301 |
| `store.py` | Every database read and write | NX-301 |
| `security.py` | Random device tokens, their hashes, the owner key | NX-304 |
| `auth.py` | Who is asking (owner, app or agent) and what each may do | NX-304 |
| `api.py` | REST: pair and remove devices, latest status, history, audit log | NX-302 |
| `agents.py` | WebSocket `/ws/agent`: agents send their status here | NX-203 |
| `live.py` | WebSocket `/ws/live`: pushes live status to the phone app | NX-303 |
| `commands.py` | Sends a command to an agent over its WebSocket and waits for the answer | NX-401, NX-402 |
| `actions.py` | REST: process list, remote actions, confirm and cancel | NX-401 to NX-404 |
| `schemas.py` | Request, response and live-message models | |
| `protocol.py` | The status report agents send (shared with the agents) | NX-203 |

Later: the brain (Ollama client + MCP client), the scheduler and the basket queue.

Run it with `scripts/run_hub.ps1`; API docs at <http://localhost:8000/docs>.
