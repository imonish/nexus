# tests/

pytest tests for the hub, the laptop agent and the scripts. Every feature gets at least one test.
(The phone app has its own tests in `mobile/__tests__/`.)

The folders have the same names as the parts they test:

| Folder | Tests |
|--------|-------|
| `devices/` | Status, live updates, remote actions, scenes, the phone's reports |
| `security/` | Tokens, the front door, pairing by QR code |
| `brain/` | The assistant, its tools, voice, music |
| `life/` | Basket, notes, photo readers, nightly batch, routines, reports |
| `laptop_agent/` | The program on each laptop, and the wake word |
| `setup/` | Settings, scripts, Docker files, health check |

`helpers.py` and `conftest.py` are shared by all of them.

Run all tests from the repo root (about a minute):

```powershell
.\.venv\Scripts\python.exe -m pytest
```

Only one part: `.\.venv\Scripts\python.exe -m pytest tests\brain`

They need no Ollama, microphone, Spotify or network: a scripted model, a pretend agent and small
sound files stand in for them. How good the *real* model is, `scripts\evaluate\eval_assistant.py` measures.
