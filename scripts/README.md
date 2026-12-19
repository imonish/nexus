# scripts/

Setup and helper scripts. Run them from the repo root.

- `run_hub.ps1`: start the hub with uvicorn on port 8000.
- `run_agent.ps1`: start the laptop agent; it reads its `AGENT_*` settings from `.env`.
- `pair_device.py`: on the hub, print the two `.env` lines (device name and token) that pair
  one device, e.g. `pair_device.py yoga`.
- `show_devices.py`: on the hub, print every device the hub knows and its latest status.
  Add `--watch` to redraw it every 5 seconds until Ctrl+C.
- `check_ollama.py`: send a test prompt to the brain model and time the reply.
- `download_models.py`: download every AI model (see `docs/models.md`). Safe to re-run.
- `check_models.py`: smoke-test every model with a tiny known task; reports time and VRAM.
- `model_checks.py`: the individual checks that `check_models.py` runs (not run directly).
