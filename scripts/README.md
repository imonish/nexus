# scripts/

Setup and helper scripts. Run them from the repo root.

- `run_hub.ps1`: start the hub with uvicorn on port 8000.
- `check_ollama.py`: send a test prompt to the brain model and time the reply.
- `download_models.py`: download every AI model (see `docs/models.md`). Safe to re-run.
- `check_models.py`: smoke-test every model with a tiny known task; reports time and VRAM.
- `model_checks.py`: the individual checks that `check_models.py` runs (not run directly).
