# tests/

pytest tests for the hub, the laptop agent and the scripts. Every feature gets at least one test.
(The phone app has its own tests in `mobile/__tests__/`.)

Run all tests from the repo root (about a minute):

```powershell
.\.venv\Scripts\python.exe -m pytest
```

They need no Ollama, microphone, Spotify or network: a scripted model, a pretend agent and small
sound files stand in for them. How good the *real* model is, `scripts\eval_assistant.py` measures.
