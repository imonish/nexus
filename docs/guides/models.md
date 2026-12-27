# AI models

Every model Nexus uses: its job, where it runs, how much space and GPU memory it takes, and
how it did in the smoke test. Measured on 2026-12-19 (Day 1) on the Legion (RTX 3060 Laptop
GPU, 6 GB of VRAM) with `scripts/setup/check_models.py`. How well they do their real job in Nexus is in
[evaluation.md](../results/evaluation.md).

**In use since Sprint 2:** the brain (1), speech to text (2), text to speech (3) and, when started, the
wake word (7). The others wait for Sprint 3 or are backups.

## The nine models

| # | Job | Model | Runs on | Download | GPU memory | Smoke test |
|---|-----|-------|---------|----------|------------|------------|
| 1 | **Brain**: commands and answers | `qwen2.5:3b` (Ollama) | GPU | 1.9 GB | 2.1 GB | PASS: "ready" |
| 2 | **Speech to text** | faster-whisper `small`, int8 | CPU | 0.5 GB | none | PASS: heard the test sentence word for word |
| 3 | **Text to speech** | Piper `en_US-lessac-medium` | CPU | 60 MB | none | PASS: spoke the test sentence |
| 4 | **Notes search** (embeddings for RAG) | `nomic-embed-text` (Ollama) | GPU | 0.3 GB | 0.4 GB | PASS: 768-number vector |
| 5 | **Receipt OCR** | PaddleOCR, PP-OCRv6 medium | CPU | 0.13 GB | none | PASS: read every line of a test receipt |
| 6 | **Meal photos** | `qwen3-vl:4b-instruct` (Ollama), since 2026-12-23 | GPU | 3.3 GB | 4.2 GB | PASS: "red" for a red circle |
| 7 | Wake word *(optional)* | openWakeWord `hey_jarvis` | CPU | 10 MB | none | PASS: silence scores 0.000 |
| 8 | Backup brain *(deleted 2026-12-22)* | `qwen3:4b` (Ollama) | GPU | 2.5 GB | 3.1 GB | Worked, but far too slow for commands |
| 9 | Backup vision *(optional)* | `moondream` (Ollama) | GPU | 1.7 GB | 2.2 GB | PASS: described the red circle |

About 7.8 GB of model files in total, 7.2 GB of it Ollama models (1.9 + 3.3 + 1.7 + 0.3).

**GPU memory** is what `nvidia-smi` shows the model really taking. `ollama ps` reports less
(2.0, 0.3, 2.6, 3.0 and 1.2 GB) because it counts only the model and its cache, not each
model process's own CUDA overhead or a vision model's image encoder. Plan with the
`nvidia-smi` numbers: for `qwen2.5vl:3b` the gap is 1.4 GB.

## Speed

| Model | Load | Answer | Generation |
|-------|------|--------|------------|
| `qwen2.5:3b` | 3.7 s | 0.23 s for one sentence (0.03 s for one word) | 128 tokens/s |
| `qwen3-vl:4b-instruct` | 3.8–5.3 s | 2.2 s for all foods in a photo | 91 tokens/s |
| `qwen2.5vl:3b` *(deleted 2026-12-23)* | 4.7–5.4 s | about 1 s for a question about a photo | 56 tokens/s |
| `qwen3:4b` | 3.7 s | 5.5 s for two sentences, after ~450 tokens of reasoning | 91 tokens/s |
| `moondream` | 2.5 s | about 1 s for a short description | 221 tokens/s |
| faster-whisper small (CPU) | 2.7 s | about 2.0 s for a 3-second sentence | |
| Piper (CPU) | | 0.13–0.23 s for 3 seconds of speech | |
| PaddleOCR (CPU) | 1.2 s | about 3.1 s per receipt | |

The very first load after a download is much slower: the brain took 44 s the first time,
then 3.7 s on every later load.

In daily use the brain answers in 0.3 s, and a spoken question takes 3.3 s in all
([evaluation.md](../results/evaluation.md#speed-of-a-spoken-question-nx-804)). The hub keeps Whisper and Piper loaded:
together with the hub itself that is about 0.5 GB of normal RAM.

## Is there a better brain? (2026-12-22)

The owner asked for the model with the best balance of quality, speed and memory. The limit is not only
that it fits: Windows needs 0.9 to 1.6 GB of the 6 GB, and the notes search should fit beside the brain. So
the brain should stay near 2 GB.

| Model | Download | What we know |
|-------|----------|--------------|
| **`qwen2.5:3b`** (now) | 1.9 GB | **Our test:** 142 of 142, 0.3 s per answer |
| `qwen3:4b` (deleted) | 2.5 GB | **Our test:** always reasons first, far too slow for commands |
| `granite4.2:3b` | 2.2 GB | Its maker reports a high tool-calling score. No independent test found |
| `qwen3.5:2b-q4_K_M` | 1.9 GB | Newer, made for tools, also reads pictures. No independent test of this size found |
| `ministral-3:3b` | 3.0 GB | Best 3B model in one [independent test](https://github.com/MikeVeerman/tool-calling-benchmark): 0.80, `qwen2.5:3b` 0.67. But 1 GB bigger |

Sizes are from the Ollama library ([qwen3.5](https://ollama.com/library/qwen3.5/tags),
[granite4.2](https://ollama.com/library/granite4.2/tags)). Other people's scores are only a hint; ours counts:

```powershell
ollama pull granite4.2:3b
```

```powershell
.\.venv\Scripts\python.exe scripts\evaluate\eval_assistant.py --model granite4.2:3b
```

A new brain has to be right at least as often *and* as fast. Then `BRAIN_MODEL` in `.env` changes, nothing
else. The prompt is tuned for `qwen2.5:3b`, so a first score a little lower is normal.

## Sharing the 6 GB GPU

Windows and open apps already use 0.9–1.6 GB of the GPU before any model loads, which
leaves 4.4–5.1 GB for models. We loaded the brain (kept loaded with `keep_alive: -1`) and
then each GPU specialist:

| Brain loaded, then load... | Fit together? | GPU in use | Brain's next answer |
|----------------------------|---------------|------------|---------------------|
| `nomic-embed-text` | Yes | 3.5 GB | 0.03 s: still loaded |
| `moondream` | Yes | 5.2 GB | 0.03 s: still loaded |
| `qwen2.5vl:3b` | **No**: Ollama unloaded the brain by itself | 4.9 GB | 2.85 s: had to reload |

What this means for Nexus:

- **Notes search can run any time.** The embeddings model fits next to the brain.
- **Meal photos push the brain out.** Brain (2.1 GB) + `qwen2.5vl:3b` (4.0 GB) + Windows
  (~1 GB) is more than 6 GB. Ollama handles it safely by swapping, but the next command
  waits ~3 s for the brain to reload. Running photos in the **nightly batch** (already the
  plan for Sprint 3) means the swap happens once a night, not after every photo.
- **Measured in the real batch:** at most 5.4 GB in use with `qwen3-vl:4b-instruct` (4.8 GB with the old meal model),
  3.3 GB with receipts ([evaluation.md](../results/evaluation.md)). It needs the GPU for itself, like the old one.
- **If a photo ever needs an answer during the day,** `moondream` fits next to the brain.
  Its answers are weaker and it has a quirk (below), so it stays the backup.
- **Another brain replaces this one; the two never run side by side.** Together they would leave
  almost no GPU memory.

## Install

Ollama must be running. From the repo root:

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-ai.txt
.\.venv\Scripts\python.exe scripts\setup\download_models.py          # all nine
.\.venv\Scripts\python.exe scripts\setup\download_models.py --core   # skip the three optional ones
.\.venv\Scripts\python.exe scripts\setup\check_models.py             # smoke-test all of them
```

Re-running `download_models.py` is safe: with everything already present it finished in 19 s
and downloaded nothing.

## Where the files go

None of these go into git; `models/` holds configs only.

| Model | Folder |
|-------|--------|
| Ollama models | `%USERPROFILE%\.ollama\models` |
| faster-whisper | `%USERPROFILE%\.cache\huggingface\hub\models--Systran--faster-whisper-small` |
| Piper voice | the folder in `PIPER_VOICE` (default `%USERPROFILE%\.cache\piper`) |
| PaddleOCR | `%USERPROFILE%\.paddlex\official_models` |
| openWakeWord | inside the package: `.venv\Lib\site-packages\openwakeword\resources\models` |

## Problems we hit, and the fixes

1. **Long folder paths break some packages.** onnxruntime (used by openWakeWord and Piper)
   and some other compiled packages failed with "The filename or extension is too long",
   because the repo's path was about 180 characters, pushing their DLLs past Windows'
   260-character limit. Fix: clone the repo to a short path such as `C:\dev\nexus`.
2. **`localhost` is slow on Windows.** `http://localhost:11434` tries IPv6 first, and every
   request to Ollama waited about 2 s for that to fail. Fix: `OLLAMA_URL` defaults to
   `http://127.0.0.1:11434`.
3. **PaddlePaddle 3.3.1 crashes on Windows** in its oneDNN code path
   (`ConvertPirAttribute2RuntimeAttribute not support`). Fix: `enable_mkldnn=False`. OCR is a
   bit slower, which is fine in the nightly batch (ADR-002).
4. **`qwen3:4b` always reasons before it answers.** Turning thinking off (`think: false`)
   does not stop it; the reasoning just ends up inside the reply. Fix: `think: true`, so
   Ollama returns the reasoning separately and the reply is clean.
5. **`moondream` gives empty answers to short questions.** Three short questions about the
   test image got an empty reply; "Describe this image." worked 4 times out of 4. Fix: its
   check asks for a description.
6. **PaddleOCR's default model changes between versions.** paddleocr 3.8.0 uses PP-OCRv6
   medium when no version is given. `requirements-ai.txt` pins the version, so this only
   changes when we upgrade it on purpose.
7. **The Ollama app logs `401` errors for `/api/me`.** That is the app checking for an
   ollama.com account, which Nexus does not need. Harmless.
8. **`hey_jarvis` is a stand-in.** It is openWakeWord's ready-made model; a custom
   "Hey Nexus" model can be trained later.
9. **Whisper on the GPU would need more NVIDIA libraries** (cuBLAS and cuDNN 9). It runs on
   the CPU instead (ADR-002), so they are not installed.
