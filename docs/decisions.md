# Decision log

Short records of why we chose something. Newest at the bottom.
Format: context → decision → why → what we would try next.

---

## ADR-001: A 3B model as the always-loaded brain

**Date:** 2026-12-19 (Day 1, NX-103)
**Status:** Accepted

### Context

The brain turns commands like "how much battery does the Yoga have?" into tool calls and short
answers. It runs on the Legion's RTX 3060 laptop GPU, which has **6 GB of VRAM**. Later sprints
also need specialist models for speech (faster-whisper), meals (a small vision-language model)
and receipts (PaddleOCR).

### Decision

Use **`qwen2.5:3b`** (Ollama's default 4-bit quantised build) as the brain, kept loaded all the time.

### Why

1. **It fits, with room for small helpers.** The weights are about 1.9 GB, and it takes
   2.1 GB of VRAM when loaded (measured below). Specialist models load on demand and unload
   afterwards with Ollama's `keep_alive`.
2. **It is fast enough for commands.** Measured: 128 tokens/s, and a one-sentence answer in
   0.23 s once loaded. A 7B–8B model would fill almost the whole card and leave no room for
   speech or vision.
3. **It is good at structured output.** Qwen 2.5 handles instructions, JSON and tool calling well
   for its size, which is what a command router needs. It does not need to write essays.
4. **It is free and local.** No API keys, no data leaving the device.

### Trade-offs we accept

- Weaker reasoning than larger models: complex multi-step requests may need to be split up.
- Less general knowledge: Nexus answers from tools and notes (RAG), not from memory.
- The meal-photo model does not fit beside it (see below), so photos wait for the nightly batch.

### Measured on Day 1

On the Legion with Ollama 0.40.24 (details in [models.md](models.md)):

| What | Result |
|------|--------|
| VRAM | 2.0 GB in `ollama ps`, 2.1 GB in `nvidia-smi` (4,096-token context) |
| Speed | 128 tokens/s; 0.23 s for a one-sentence answer once loaded |
| Load time | 3.7 s (44 s the very first time after the download) |
| Next to the embeddings model or `moondream` | Both fit; the brain stays loaded |
| Next to `qwen2.5vl:3b` (4.0 GB) | Does not fit: Ollama unloads the brain, which takes 2.85 s to come back |

The earlier estimate of "about 3 GB free for a specialist" was too hopeful for vision: Windows
itself uses about 1 GB of the card, and `qwen2.5vl:3b` really takes 4.0 GB, not the 2.6 GB that
`ollama ps` reports. That is why meal photos belong in the nightly batch.

### What we would try next if it is not good enough

Measured on Day 10 with the evaluation set in `data/`:

1. **`qwen3:4b`**: newer and better at reasoning and tool use. Already downloaded as the backup
   brain: 3.1 GB of VRAM and 91 tokens/s, but it reasons before every answer (about 450 tokens,
   5.5 s, before a two-sentence reply). Good for hard questions, too slow for quick commands.
2. **`llama3.2:3b`**: same size class, different training; a good second opinion on tool calling.
3. Only if both fail: a better prompt and few-shot examples before reaching for a bigger model,
   because a bigger model breaks the 6 GB budget.

Switching is one line in `.env` (`BRAIN_MODEL=...`), so comparing models is cheap.

---

## ADR-002: Speech and OCR run on the CPU

**Date:** 2026-12-19 (Day 1, model setup)
**Status:** Accepted

### Context

The GPU has 6 GB of VRAM, and Windows already uses about 1 GB of it before any model loads.
The brain and the vision model can only run well on the GPU. Speech-to-text, text-to-speech
and OCR are smaller models that also have good CPU builds.

### Decision

- **faster-whisper `small`, int8, on the CPU** for speech to text.
- **Piper `en_US-lessac-medium` on the CPU** for text to speech.
- **PaddleOCR (PP-OCRv6 medium, the default in paddleocr 3.8.0) with the CPU build of
  PaddlePaddle** for receipts and screenshots.

### Why (measured on the Legion, warm models)

| Model | Task | Time |
|-------|------|------|
| Piper | Speak a 3.1 s sentence | 0.13–0.23 s (about 20× faster than real time) |
| faster-whisper small int8 | Transcribe that 3.1 s sentence | about 2.0 s (load once: 2.7 s) |
| PaddleOCR PP-OCRv6 medium | Read a small receipt image | about 3.1 s |

All three are fast enough for their jobs and use **zero VRAM**, so the GPU stays free for the
LLMs. Whisper understood the test sentence almost word for word.

### Trade-offs we accept

- About 2 s of speech recognition is added to every voice command.
- OCR runs with PaddlePaddle's oneDNN acceleration turned off (`enable_mkldnn=False`), because
  PaddlePaddle 3.3.1 crashed in that code path on the Legion. It is slower, but OCR runs in the
  nightly batch, where a few seconds per receipt does not matter.

### What we would try next

- Voice too slow: `base.en` instead of `small` (faster, a bit less accurate), or whisper on the
  GPU (needs NVIDIA's cuBLAS and cuDNN 9 libraries and about 1 GB of VRAM).
- OCR too slow: test an older PaddlePaddle (3.2.x) to see whether oneDNN works there, or
  switch to the much smaller PP-OCRv5 *mobile* models.
