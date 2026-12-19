# Progress log

One entry per day: what was done, what is blocked, ticket IDs.

---

## Day 1 (2026-12-19): Kickoff and environment setup

Sprint 1 · Device hub · budget 5.5 h

### Tickets

| Ticket | Title | Status | Notes |
|--------|-------|--------|-------|
| NX-101 | GitHub repo and folder structure | 🟡 Local repo done, GitHub push open | Folders with READMEs, `.gitignore`, `.env.example`, MIT `LICENSE`, `CLAUDE.md`, all committed. The GitHub repo does not exist yet (owner). |
| NX-102 | Python and Node environments | ✅ Done | Python 3.11.9, Node 26.13.0, npm 11.20.0, Git 2.56.0. `.venv` + pinned `requirements.txt`, `hub/config.py`, `GET /health`. Expo CLI runs (`create-expo-app --help`). |
| NX-103 | Ollama and the brain model | ✅ Done | Ollama 0.40.24 installed, `qwen2.5:3b` pulled. `scripts/check_ollama.py` got a reply in 0.23 s at 128 tokens/s. ADR-001 updated with the measurements. |
| NX-104 | Tailscale network | 🟡 Docs done, manual steps open | `docs/setup-tailscale.md` checklist and `scripts/run_hub.ps1`. Tailscale is not installed on any device yet. |
| NX-105 | Architecture diagram and README | ✅ Done | `docs/architecture.md` (Mermaid + one paragraph per component) and full `README.md`. |

### Verified today

- `pytest`: 17 passed (health endpoint, config loading, Ollama check, model checks and the
  download script, all with a fake Ollama).
- `ruff check` and `ruff format --check`: clean.
- `scripts/run_hub.ps1` started the hub; `http://127.0.0.1:8000/health` returned
  `{"status":"ok","service":"nexus-hub","version":"0.1.0"}`.
- `scripts/check_ollama.py` with Ollama not running: prints a clear error and exits with code 1.
  With Ollama running: a one-sentence reply in 0.23 s.
- `scripts/check_models.py`: all nine models pass.
- `scripts/download_models.py` run again with everything present: 19 s, nothing downloaded twice.

### Extra: every AI model installed and tested

- Downloaded all nine models on the model list, about 10 GB: brain, speech to text, text to
  speech, notes search, receipt OCR and meal photos, plus the wake word and two backups.
- New scripts with tests: `scripts/download_models.py`, and `scripts/check_models.py` with its
  checks in `scripts/model_checks.py`.
- All nine pass their smoke test. Speeds, GPU memory and the problems we fixed are in
  [models.md](models.md). Speech and OCR run on the CPU: ADR-002 in [decisions.md](decisions.md).
- **Main finding:** the brain (2.1 GB) and the meal-photo model `qwen2.5vl:3b` (4.0 GB) cannot
  share the 6 GB GPU. Ollama swaps them by itself, and the brain takes ~3 s to come back.
  The notes-search model and `moondream` fit next to the brain. This supports running photos in
  the nightly batch.

### Definition of done

- [ ] Repo pushed to GitHub with the full folder structure: committed locally, push pending (owner)
- [x] `pytest` passes
- [x] `GET /health` works on the Legion at `http://localhost:8000/health`
- [x] `python scripts/check_ollama.py` prints a reply and response time
- [ ] The same `/health` URL opens from the phone over Tailscale: needs Tailscale + firewall rule
- [x] `docs/progress.md` updated

### Blocked / waiting on the owner

- **Tailscale** on the Legion, Yoga and phone, plus the firewall rule: follow
  `docs/setup-tailscale.md`.
- **GitHub push:** create an empty repo called `nexus` on github.com (no README, licence or
  `.gitignore`; the repo already has them), then push the local commits to it.

### Notes

- The Mermaid diagram was not rendered locally (no network in the preview); check it on GitHub
  after pushing.
- pytest shows one warning from Starlette: using `httpx` with its test client is deprecated in
  favour of `httpx2`. Harmless for now; revisit when we next touch test dependencies.

### Measurements (brain, `qwen2.5:3b`)

| Metric | Value |
|--------|-------|
| First response time (includes model load) | 3.7 s; 87.8 s on the very first run after the download (44.2 s of it loading) |
| Warm response time | 0.23 s for a one-sentence answer |
| Generation speed (tokens/s) | 128 |
| VRAM used by `qwen2.5:3b` (`nvidia-smi`) | 2.1 GB (2.0 GB in `ollama ps`) |

### Next: Day 2

Laptop agent (`agents/windows/`): read system status with `psutil` and report it to the hub.
