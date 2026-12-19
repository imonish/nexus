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

1. **It fits with room to spare.** The weights are about 1.9 GB. With a normal context window it
   should use roughly 2.5–3 GB of VRAM (to measure with `ollama ps` and `nvidia-smi` once Ollama
   is installed). That leaves about 3 GB for **one** specialist model at a time, loaded on demand
   and unloaded afterwards with Ollama's `keep_alive`.
2. **It is fast enough for commands.** A 3B model on a 3060 should generate well above
   reading speed, so a voice command gets an answer in a second or two. A 7B–8B model would
   fill almost the whole card and leave no room for speech or vision.
3. **It is good at structured output.** Qwen 2.5 handles instructions, JSON and tool calling well
   for its size, which is what a command router needs. It does not need to write essays.
4. **It is free and local.** No API keys, no data leaving the device.

### Trade-offs we accept

- Weaker reasoning than larger models: complex multi-step requests may need to be split up.
- Less general knowledge: Nexus answers from tools and notes (RAG), not from memory.

### What we would try next if it is not good enough

Measured on Day 10 with the evaluation set in `data/`:

1. **`qwen3:4b`**: newer, better at reasoning and tool use, still small enough (about 2.5 GB).
2. **`llama3.2:3b`**: same size class, different training; a good second opinion on tool calling.
3. Only if both fail: a better prompt and few-shot examples before reaching for a bigger model,
   because a bigger model breaks the 6 GB budget.

Switching is one line in `.env` (`BRAIN_MODEL=...`), so comparing models is cheap.
