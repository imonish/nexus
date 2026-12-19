# Progress log

One entry per day: what was done, what is blocked, ticket IDs.

---

## Day 1 (2026-12-19): Kickoff and environment setup

Sprint 1 · Device hub · budget 5.5 h

### Tickets

| Ticket | Title | Status | Notes |
|--------|-------|--------|-------|
| NX-101 | Repo and folder structure | ✅ Done | Folders with READMEs, `.gitignore`, `.env.example`, MIT `LICENSE`, `CLAUDE.md`. |
| NX-102 | Python and Node environments | ✅ Done | Python 3.11.9, Node 26.13.0, npm 11.20.0, Git 2.56.0. `.venv` + pinned `requirements.txt`, `hub/config.py`, `GET /health`. Expo CLI runs (`create-expo-app --help`). |
| NX-103 | Ollama and the brain model | 🟡 Code done, waiting on install | `scripts/check_ollama.py` + tests + ADR-001 in `decisions.md`. Ollama is not installed yet, so `qwen2.5:3b` is not pulled and the live check has not run. |
| NX-104 | Tailscale network | 🟡 Docs done, manual steps open | `docs/setup-tailscale.md` checklist and `scripts/run_hub.ps1`. Tailscale is not installed on any device yet. |
| NX-105 | Architecture diagram and README | ✅ Done | `docs/architecture.md` (Mermaid + one paragraph per component) and full `README.md`. |

### Verified today

- `pytest`: 8 passed (health endpoint, config loading, Ollama check with a fake Ollama).
- `ruff check` and `ruff format --check`: clean.
- `scripts/run_hub.ps1` started the hub; `http://127.0.0.1:8000/health` returned
  `{"status":"ok","service":"nexus-hub","version":"0.1.0"}`.
- `scripts/check_ollama.py` with Ollama not running: prints a clear error and exits with code 1.

### Definition of done

- [ ] Repo pushed to GitHub with the full folder structure: committed locally, push pending (owner)
- [x] `pytest` passes
- [x] `GET /health` works on the Legion at `http://localhost:8000/health`
- [ ] `python scripts/check_ollama.py` prints a reply and response time: needs Ollama installed
- [ ] The same `/health` URL opens from the phone over Tailscale: needs Tailscale + firewall rule
- [x] `docs/progress.md` updated

### Blocked / waiting on the owner

- **Ollama not installed** (`winget install --id Ollama.Ollama -e`), then `ollama pull qwen2.5:3b`
  and `python scripts/check_ollama.py`. Record the response time and tokens/s here.
- **Tailscale** on the Legion, Yoga and phone, plus the firewall rule: follow
  `docs/setup-tailscale.md`.
- **GitHub push:** the GitHub CLI (`gh`) is not installed; create the repo on github.com or
  install `gh`, then push.

### Notes

- The Mermaid diagram was not rendered locally (no network in the preview); check it on GitHub
  after pushing.
- pytest shows one warning from Starlette: using `httpx` with its test client is deprecated in
  favour of `httpx2`. Harmless for now; revisit when we next touch test dependencies.

### Measurements (fill in once Ollama runs)

| Metric | Value |
|--------|-------|
| First response time (includes model load) | |
| Warm response time | |
| Generation speed (tokens/s) | |
| VRAM used by `qwen2.5:3b` (`nvidia-smi`) | |

### Next: Day 2

Laptop agent (`agents/windows/`): read system status with `psutil` and report it to the hub.
