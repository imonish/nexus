# hub/

The central FastAPI service that runs on the Legion. Everything else talks to it.

What lives here:

- `main.py`: the FastAPI app (REST endpoints, later WebSockets).
- `config.py`: the only place settings are read from `.env`.
- Later: the brain (Ollama client + MCP client), the scheduler and basket queue,
  the database models, and the security layer (pairing tokens, confirmations, audit log).

Run it with `scripts/run_hub.ps1`.
