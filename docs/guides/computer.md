# What computer do you need?

**Short answer:** a Windows computer with 16 GB of memory and 15 GB of free disk space. A graphics card makes Nexus
faster, but it also works without one.

| | Without a graphics card | With an NVIDIA card |
|---|---|---|
| **Processor** | 4 modern cores work, 8 are better | 4 modern cores |
| **Memory (RAM)** | 16 GB | 16 GB |
| **Graphics memory** | none | 6 GB (4 GB is enough without meal photos) |
| **Free disk space** | about 15 GB | about 15 GB |
| **Feels like** | a short wait for every answer | a talk |

Only devices and the remote control, no AI? Then any Windows computer with 2 GB of free disk space is enough
(`setup.ps1 -NoModels`).

You also need an Android phone and a free Tailscale account.

## Measured, not guessed

One laptop, three ways: with its graphics card, with the card switched off, and with the card off and only four of its
eight cores. The questions come from our test set, with the real model and the real tools.

| Seconds (the middle value) | RTX 3060, 6 GB | No card, 8 cores | No card, 4 cores |
|---|---|---|---|
| **A spoken question, all together** | **2.3** | **5.3** | **8.5** |
| Hear (faster-whisper, always on the processor) | 1.9 | 1.9 | 2.1 |
| Think (qwen2.5:3b and the tools) | 0.3 | 3.3 | 6.3 |
| Speak (Piper, always on the processor) | 0.1 | 0.1 | 0.1 |
| The very first question after a start | 1.0 | 12.8 | 15.9 |
| Read a receipt | 11.1 | 16.3 | 16.9 |
| Read a meal photo | 2.2 | 46.6 | not measured |
| Right answers | 24 of 24 | 24 of 24 | 12 of 12 |

What this shows:

- **The answers are the same.** Without a card the model is slower, not worse.
- **Thinking is what gets slower.** Hearing and speaking never used the card.
- **The first question is the slowest,** because the model has to read all its instructions once. After that it remembers
  most of them.
- **Meal photos need the card.** Without one, let Nexus read them at night (`NIGHTLY_AT` in `.env`); nobody waits then.

**How much memory?** The brain takes 2.2 GB and the hub about 1.2 GB. The photo model took 4.4 GB while it read a photo
without the card, and up to 5.4 GB of graphics memory with it. It is never loaded together with the brain.

## Test your own computer

After the setup, with Ollama running:

```powershell
.\.venv\Scripts\python.exe scripts\evaluate\benchmark.py            # with your graphics card
.\.venv\Scripts\python.exe scripts\evaluate\benchmark.py --no-gpu   # as if you had none
```

It takes one to five minutes, opens and closes nothing on your computer, and ends with a sentence like "A spoken question
takes 5.3 s. Usable: a short wait."

## What this does not tell

- Everything ran on **one** laptop: AMD Ryzen 7 5800H, 16 GB (Windows can use 13.9), RTX 3060 Laptop, on the charger, on 2026-12-27. "Four cores"
  means four of *its* cores. An older processor is slower.
- 8 GB of memory was not tested. The parts would just fit, but Windows needs space, too.
- AMD and Intel graphics cards were not tested. Ollama can use some of them.
- Times are from one run for each column, with questions in a fixed order. Another order changes the "think" line without a
  card, because the model then remembers less from the question before: six questions far apart took 7.8 s instead of 3.3 s.
