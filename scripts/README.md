# scripts/

Run them from the project folder. The two you need every day are right here:

- `run_hub.ps1`: start the hub on port 8000.
- `run_agent.ps1`: start the laptop agent; it reads its `AGENT_*` settings from `.env`.

## setup/: once, on a new computer

- `setup.ps1`: all of it in one go (the same as `Set up Nexus.cmd` in the project folder). `-Check` only looks, `-NoModels` leaves the AI out.
- `make_env.py`: make `.env` with a new secret and pair this computer. It never shows the secret.
- `download_models.py`: download every AI model (see `docs/guides/models.md`). Safe to run again.
- `check_models.py`: try every model with a tiny task; reports time and GPU memory. (`model_checks.py` holds the single checks.)
- `check_ollama.py`: send a test question to the brain model and time the reply.
- `install_hub_task.ps1`: start the hub every time you sign in, without a window; its log is `logs\hub.log`.
- `install_agent_task.ps1`: the same for the laptop agent. For both, `-DryRun` only checks and `-Uninstall` removes it.
- `spotify_login.py`: sign Nexus in to Spotify (optional). Without a client id it explains, step by step, how to get one.

## devices/: connect a phone or a laptop

- `pair_phone.py`: pair a phone with a QR code (the same as `Pair a phone.cmd` in the project folder).
- `pair_device.py`: pair a device in the database and print its new token once, e.g. `pair_device.py yoga` or
  `pair_device.py phone-app --kind app`. `--replace` gives a paired device a new token and cancels the old one.
- `show_devices.py`: print every paired device and its latest status, signed in with `PAIRING_SECRET`. `--watch` redraws it
  every 5 seconds until Ctrl+C.

## evaluate/: how good is it?

- `eval_assistant.py`: score the brain on the 162 questions in `data/eval/`, on made-up devices. About a minute; `--all` shows
  every answer, `--model <name>` compares another model.
- `eval_receipts.py`: score receipt reading, about two minutes. `--folder` tests your own receipts.
- `make_receipts.py`: draw the test receipts (`--practice` draws the ones used for tuning).
- `eval_meals.py`: score meal reading: foods found, and how far off the calories are.
- `get_meal_photos.py`: download the 20 free meal photos for it (about 6 MB, from Wikimedia Commons, which wants a `--contact`:
  your e-mail or web page).
- `benchmark.py`: how fast is Nexus on this computer, with the graphics card and without (`--no-gpu`)? Results: `docs/guides/computer.md`.
- `measure_voice.py`: time a spoken question step by step on the running hub (about a minute).
