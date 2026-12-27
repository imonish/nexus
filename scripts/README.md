# scripts/

Setup and helper scripts. Run them from the repo root.

- `run_hub.ps1`: start the hub with uvicorn on port 8000.
- `run_agent.ps1`: start the laptop agent; it reads its `AGENT_*` settings from `.env`.
- `install_agent_task.ps1`: start the agent at every logon, without a window (Task Scheduler).
  `-DryRun` only checks; `-Uninstall` removes it.
- `install_hub_task.ps1`: the same for the hub; its log is `logs\hub.log`.
- `pair_phone.py`: pair a phone with a QR code (the same as `Pair a phone.cmd` in the project folder).
- `pair_device.py`: on the hub, pair a device in the database and print its new token once,
  e.g. `pair_device.py yoga`, `pair_device.py phone-app --kind app`. `--replace` gives a
  paired device a new token and cancels the old one.
- `show_devices.py`: on the hub, print every paired device and its latest status, signed in
  with `PAIRING_SECRET`. Add `--watch` to redraw it every 5 seconds until Ctrl+C.
- `spotify_login.py`: sign Nexus in to Spotify (optional). Without a client id it explains, step by
  step, how to get one.
- `eval_assistant.py`: score the brain on the 162 questions in `data/eval/`, on made-up devices. About
  a minute; `--all` shows every answer, `--model <name>` compares another model.
- `make_receipts.py`: draw the test receipts (`--practice` draws the ones used for tuning).
- `eval_receipts.py`: score receipt reading, about two minutes. `--folder` tests your own receipts.
- `get_meal_photos.py`: download the 20 free meal photos for `eval_meals.py` (about 6 MB, from Wikimedia Commons, which wants a
  `--contact`: your email or web page).
- `eval_meals.py`: score meal reading: foods found, and how far off the calories are.
- `measure_voice.py`: time a spoken question step by step on the running hub (about a minute).
- `check_ollama.py`: send a test prompt to the brain model and time the reply.
- `download_models.py`: download every AI model (see `docs/models.md`). Safe to re-run.
- `check_models.py`: smoke-test every model with a tiny known task; reports time and VRAM.
- `model_checks.py`: the individual checks that `check_models.py` runs (not run directly).
