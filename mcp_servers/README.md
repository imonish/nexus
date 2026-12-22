# mcp_servers/

Tool servers the brain can call through the Model Context Protocol (MCP). One folder per server:

| Server | Tools | Sprint |
|--------|-------|--------|
| `device` | `get_status`, `list_processes`, `open_app`, `close_app` (only proposes), `run_scene` | 2 |
| `music` | `play_music`, `pause_music`, `find_songs` (Spotify, optional) | 2 |
| `notes` | `save_note`, `search_notes` (by meaning, ChromaDB) | 3 |
| `receipt` (Day 13) | Read receipts with PaddleOCR | 3 |
| `vision` (Day 13) | Describe meals with a small vision-language model | 3 |
| `routine` | Routines, reminders and check-ins | 3 |

How they work ([ADR-011](../docs/decisions.md)):

- They run **inside the hub, in memory**: no extra process and no port.
- Each one gets a *backend* that is tied to the person asking, so a tool can never do more than
  that person could do in the app. Closing an app still waits for the PIN.
- **They answer in short sentences, not JSON.** A 3B model repeats a sentence correctly much more
  often than it reads numbers out of nested JSON.

Speech was planned as a server too. It is a module of the hub now (`hub/speech/`), because the model
never decides to listen or speak ([ADR-013](../docs/decisions.md)).

Rule for Sprint 3: any server that needs a model loads it on demand and unloads it after use, because
only the brain model may stay in the 6 GB of VRAM.
