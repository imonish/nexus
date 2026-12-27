<div align="center">

<img src="mobile/assets/logo.png" width="88" alt="Nexus logo">

# Nexus

**My own AI assistant, living on my own computer.**<br>
One phone app for my laptops, my phone, my meals and my notes. No cloud AI. No monthly bill.

[See it](#-see-it-work) · [Say this](#-things-you-can-say) · [Run it yourself](#-run-it-on-your-own-computer) · [Phone app](#-the-phone-app) · [How it works](#-how-it-works) · [Folders](#-where-is-what) · [Results](#-is-it-any-good)

🔊 **Press play for the full film, with sound** (2 minutes 32)

https://github.com/user-attachments/assets/eb25192d-e722-47fa-b2b2-57d711bcf45b

</div>

---

## 👋 What is it?

Think of a smart assistant, but **the brain is in your own room** and not in somebody's data centre.

- 💻 **Your computer is the server.** It runs the AI, keeps the data and does the work.
- 📱 **The phone app is the remote control.** It works from anywhere, over a private network.
- 🔒 **Nothing goes to an AI company.** Your voice, photos and notes stay on your own devices.

## 🎬 See it work

<table>
<tr>
<td align="center" width="33%"><img src="docs/images/voice.webp" width="250" alt="Holding the button and asking: Is my laptop charging? The answer appears and is read aloud"><br><b>🎙️ Just ask</b><br>Hold the button and talk. It answers out loud in about 3 seconds.</td>
<td align="center" width="33%"><img src="docs/images/control.webp" width="250" alt="Asking to close the calculator: the app asks for the PIN first"><br><b>🕹️ Control the laptop</b><br>Opening an app just happens. Closing one asks for your PIN first.</td>
<td align="center" width="33%"><img src="docs/images/photos.webp" width="250" alt="Adding a photo of a receipt: the shop and the amount are read from it"><br><b>🧾 Read photos</b><br>Computer vision reads receipts, and names the food on your plate.</td>
</tr>
<tr>
<td align="center"><img src="docs/images/reminder.webp" width="250" alt="Typing: Remind me to drink water every day at 8 PM. The reminder appears in the list"><br><b>⏰ Reminders</b><br>One sentence, and the phone rings every day.</td>
<td align="center"><img src="docs/images/notes.webp" width="250" alt="Asking about a present for mother: the note about a gift idea for mom is found"><br><b>📝 Find notes by meaning</b><br>Ask for “a present”, and it finds “gift idea”.</td>
<td align="center"><img src="docs/images/week.webp" width="250" alt="Weekly report with charts for calories, spending and sleep"><br><b>📊 Your week on one page</b><br>Food, money, sleep and habits.</td>
</tr>
</table>

<sub>These are recordings of the real app (its browser version) with the real AI models on my laptop. The data is made up, and the narrator is an AI voice too.</sub>

## 💬 Things you can say

| Say or type this | And this happens |
|---|---|
| “Is my laptop charging?” | It looks at the laptop and tells you |
| “Open the calculator” | It opens, on the laptop |
| “Close the calculator” | It asks for your PIN, then closes it |
| “I'm home” | Your work apps open, and the music starts (music needs Spotify Premium) |
| “Remind me to drink water every day at 8 PM” | A daily alarm on the phone |
| “Save a note: the bike needs new brakes” | Saved, and easy to find again |
| “What did I write about the motorcycle?” | It finds the note about the bike |

## 🚀 Run it on your own computer

**You need:** a Windows computer with 16 GB of memory, an Android phone, and a free [Tailscale](https://tailscale.com) account
for the private network. **A graphics card is nice, but not needed:**

| Measured on my laptop | With an NVIDIA card (6 GB) | Without a graphics card |
|---|---|---|
| A spoken question, all together | **2.3 s** | **5.3 s** |
| Reading a meal photo | 2 s | 47 s |
| Right answers | 24 of 24 | 24 of 24 |

More numbers, and a test for your own computer: [docs/guides/computer.md](docs/guides/computer.md).

### 🤖 The easy way: let an AI helper do it

Do you use **Codex**, **Claude Code** or another coding agent? Give it this one sentence. The steps are waiting in
[AGENTS.md](AGENTS.md):

```text
Set up Nexus on this computer: https://github.com/imonish/nexus. Read AGENTS.md first and follow it step by step. Tell me in simple words when I have to do something myself.
```

### 🖱️ The double-click way

1. Install [Python 3.11, 3.12 or 3.13](https://www.python.org/downloads/), [Git](https://git-scm.com/downloads) and
   [Ollama](https://ollama.com/download), then get the code: `git clone https://github.com/imonish/nexus.git C:\dev\nexus`
2. Double-click **`Set up Nexus.cmd`**. It checks your computer, installs the packages, makes your settings with a fresh
   secret key, and downloads the AI models (about 6 GB, from Ollama, Hugging Face and Paddle).
3. Double-click **`Start Nexus.cmd`**.
4. Put the app on the phone ([how](#-the-phone-app)), switch Tailscale on, double-click **`Pair a phone.cmd`** and scan the
   code. Done! 🎉

<details>
<summary><b>Every step by hand</b></summary>

<br>

**1. Get the code and start the hub.** Install [Python 3.11+](https://www.python.org/downloads/), Git and
[Ollama](https://ollama.com/download), then in PowerShell:

```powershell
git clone https://github.com/imonish/nexus.git C:\dev\nexus
cd C:\dev\nexus
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Open `.env`, put a long random text behind `PAIRING_SECRET=`, and start the hub:

```powershell
.\scripts\run_hub.ps1
```

**2. Connect this computer.** In a second window. The first command prints two lines for your `.env`:

```powershell
.\.venv\Scripts\python.exe scripts\devices\pair_device.py legion
.\scripts\run_agent.ps1
```

**3. Connect the phone.** Put the app on it ([how](#-the-phone-app)), switch Tailscale on, double-click
**`Pair a phone.cmd`** and scan the code. Done! 🎉

</details>

<details>
<summary><b>Add the AI models</b> (about 10 GB: hearing, thinking, speaking, seeing)</summary>

<br>

Ollama must be running. The list, and how much memory each model needs: [docs/guides/models.md](docs/guides/models.md).

```powershell
# 8. Model runtimes (speech, OCR, wake word), then the model weights
.\.venv\Scripts\python.exe -m pip install -r requirements-ai.txt
.\.venv\Scripts\python.exe scripts\setup\download_models.py

# 9. Smoke-test every model: time, VRAM, pass/fail
.\.venv\Scripts\python.exe scripts\setup\check_models.py

# Quick check of just the brain: reply, response time, tokens/s
.\.venv\Scripts\python.exe scripts\setup\check_ollama.py
```

Then restart the hub. Use a **short folder** like `C:\dev\nexus`: some AI packages cannot load from a very long path.

</details>

<details>
<summary><b>Start by itself</b> every time you sign in</summary>

<br>

```powershell
.\scripts\setup\install_hub_task.ps1
.\scripts\setup\install_agent_task.ps1
```

No window opens, and a hub that crashed is back within a minute. `-Uninstall` undoes it.

</details>

<details>
<summary><b>More devices, more ways</b> (second laptop, Spotify, your own server with Docker)</summary>

<br>

- **A second laptop:** it only needs the small agent, see [agents/windows/README.md](agents/windows/README.md).
- **Spotify (optional):** `.\.venv\Scripts\python.exe scripts\setup\spotify_login.py` tells you what to do.
- **A server with Docker (optional):** `docker-compose.yml` starts the hub and Ollama on a computer with an NVIDIA card. Its settings
  are tested, but the image has **not been built yet**: my laptop has no Docker ([ADR-024](docs/design/decisions.md)).
- **It does not answer?** The hub talks only to this computer and to your Tailscale devices. Plain home Wi-Fi is refused on purpose.
  Setup: [docs/guides/setup-tailscale.md](docs/guides/setup-tailscale.md).

</details>

## 📱 The phone app

An Android app made with React Native (Expo), tested on a real OnePlus 11R. The lion on the home screen is a live 3D model: it looks around,
follows the light of the day, and turns into a ring of sparks when it listens.

**⬇️ [Download the app (nexus.apk)](https://github.com/imonish/nexus/releases/latest/download/nexus.apk)**, 68 MB, for Android 7 and newer

1. Open this page **on the phone** and tap the download.
2. Open the file. Android asks if your browser may install apps: allow it, for this one time. Google Play Protect may also ask, because the
   app is not from the Play Store.
3. No laptop yet? Tap **Look around without a laptop**: a demo with sample data.

The app talks only to your own hub. It asks for the camera (to scan the code), the microphone (to hear you) and the location (to find
a lost phone), each one when you first need it.

<details>
<summary><b>Build it yourself</b>, or try it in a browser</summary>

<br>

Every step to build the app with Android Studio is in [mobile/README.md](mobile/README.md). The demo also runs in a browser:

```powershell
cd mobile
npm install
npx expo start --web
```

</details>

## 🧠 How it works

![The phone app is the remote control. My computer is the server and runs all the AI: hearing, thinking, speaking, seeing, notes and database. A private network joins them.](docs/images/how.jpg)

When I ask “Is my laptop charging?”:

1. 👂 **Whisper** turns my voice into text.
2. 🧠 **qwen2.5**, a small model with 3 billion parameters, picks the right tool. It never guesses the battery, it looks it up.
3. 🔧 The **tool** asks the laptop. Tools speak MCP, a standard way to connect an AI with programs.
4. 🗣️ **Piper** reads the answer aloud.

The hard part was the **6 GB of graphics memory**. Only the small brain stays loaded. The big vision model comes in at night, reads the photos of the day
one after the other, and leaves again.

<details>
<summary><b>The full picture</b> (architecture)</summary>

<br>

```mermaid
flowchart TB
    subgraph phone["Android phone"]
        app["Nexus app<br/>Expo / React Native"]
        aagent["Android agent"]
    end

    subgraph legion["Hub: Lenovo Legion, RTX 3060 6 GB"]
        api["FastAPI backend<br/>REST + WebSockets"]
        sec["Security<br/>private addresses only, limits,<br/>pairing tokens, confirmations, audit log"]
        db[("SQLite<br/>Postgres later")]
        brain["Brain: qwen2.5:3b via Ollama<br/>always loaded"]
        mcpc["MCP client"]
        basket["Basket queue<br/>+ nightly batch"]
        lagent["Windows agent"]
        voice["Speech, on the CPU<br/>faster-whisper, Piper"]
        subgraph servers["MCP servers"]
            device["device"]
            music["music<br/>Spotify, optional"]
            notes["notes<br/>ChromaDB search"]
            routine["routine"]
            readers["receipt, vision<br/>only in the nightly batch"]
        end
    end

    subgraph yoga["Lenovo Yoga"]
        yagent["Windows agent"]
    end

    app <-->|"Tailscale"| api
    aagent <-->|"Tailscale"| api
    yagent <-->|"Tailscale"| api
    lagent <--> api
    api --- sec
    api --> db
    api --> voice
    api --> brain
    brain --> mcpc
    mcpc --> servers
    api --> basket
    basket --> servers
```

Every part explained, and one request from start to end: [docs/design/architecture.md](docs/design/architecture.md).

</details>

<details>
<summary><b>Tech stack, and why</b></summary>

<br>

| Area | Technology | Why |
|------|------------|-----|
| Hub API | FastAPI, Uvicorn, Pydantic v2 | Typed, async, automatic API docs |
| Config | pydantic-settings + `.env` | One typed source of settings, secrets stay out of git |
| Database | SQLite via SQLModel / SQLAlchemy | Zero setup; Postgres later by changing one URL |
| Brain | Ollama + `qwen2.5:3b` | Free, local, fits 6 GB with room for one specialist |
| Tools | MCP Python SDK | Standard protocol for LLM tool calling |
| Speech | faster-whisper, Piper | Fast local speech-to-text and text-to-speech |
| Music | Spotify Web API with PKCE (optional) | Play, pause and search by voice; no secret to store |
| Vision and OCR | Small vision-language model, PaddleOCR | Meal photos and receipts |
| Notes search | ChromaDB | Local vector store for RAG |
| Phone app | Expo / React Native (TypeScript) | One codebase, fast Android iteration |
| 3D lion | WebGL in a WebView, fully offline | No heavy 3D library ([ADR-025](docs/design/decisions.md)) |
| Device agents | Python, psutil, websockets | System stats over one live connection to the hub |
| Network | Tailscale | Private encrypted network, no open router ports |
| Quality | pytest, ruff, jest | Tests and linting |
| Packaging | Task Scheduler scripts, Docker Compose (optional) | Starts by itself; can move to another computer |

</details>

## 📂 Where is what?

| Folder | What is inside |
|---|---|
| 📱 [`mobile/`](mobile) | **The phone app:** screens, the lion, and the part that lets the hub find and ring the phone |
| 🧠 [`hub/`](hub) | **The server on my computer:** [`devices`](hub/devices), [`security`](hub/security), [`brain`](hub/brain), [`speech`](hub/speech), [`readers`](hub/readers) (computer vision), [`basket`](hub/basket), [`life`](hub/life), [`reports`](hub/reports) |
| 🔧 [`mcp_servers/`](mcp_servers) | **The tools the AI may use,** one folder per tool |
| 💻 [`agents/`](agents) | **The small program on each laptop** that reports its status and opens apps |
| 🚀 [`scripts/`](scripts) | **Start here to run it:** [`setup`](scripts/setup), [`devices`](scripts/devices) (pairing), [`evaluate`](scripts/evaluate) |
| ✅ [`tests/`](tests) | **480 tests,** sorted like the hub |
| 📊 [`data/`](data) | **Food table and test questions** (never personal data) |
| 📚 [`docs/`](docs) | **To read more:** [`design`](docs/design), [`guides`](docs/guides), [`results`](docs/results), [`launch`](docs/launch) |

Every folder has a short README that explains its files.

## 🎯 Is it any good?

I measured it, the good and the bad ([how](docs/results/evaluation.md)):

| | |
|---|---|
| New questions it had never seen, right on the first try | **22 of 24** |
| All 162 test questions, after the fixes | **162** |
| From the end of my question to a spoken answer | **3.3 seconds** |
| Receipts: fields read correctly | **77 of 80**, on receipts I made myself |
| Meals: foods found | **64%**, calories 27% off on average. A hint, not a measurement |
| Graphics memory | **2.2 GB** all day, at most 5.4 of 6 GB at night |
| Automated tests | **480** for the hub, **108** for the app |

## 🔒 Is it safe?

- **One scan, one use.** The pairing code works once and only for 10 minutes. The hub keeps a fingerprint of each key, never the key.
- **Risky things ask first.** The AI may only suggest closing an app. You confirm it, with your PIN.
- **Everything is written down.** An audit log shows who did what, and when.
- **No open doors.** No router port is opened, and strangers get no answer.

More, with what it does *not* protect against: [docs/design/security.md](docs/design/security.md).

## 🛠️ For developers

<details>
<summary><b>Tests and measurements</b></summary>

<br>

```powershell
.\.venv\Scripts\python.exe -m pytest
cd mobile; npm test
```

```powershell
# 10. How good is the assistant? 162 questions on made-up devices, about a minute
.\.venv\Scripts\python.exe scripts\evaluate\eval_assistant.py

# 11. How long does a spoken question take? Needs the running hub, about a minute
.\.venv\Scripts\python.exe scripts\evaluate\measure_voice.py

# 12. Optional: Spotify. Without a client id it tells you how to get one
.\.venv\Scripts\python.exe scripts\setup\spotify_login.py
```

</details>

<details>
<summary><b>How it was built</b>: 15 days, three sprints</summary>

<br>

| Sprint | Days | Theme | Scope | Status |
|--------|------|-------|-------|--------|
| 1 | 1–5 | **Device hub** | Setup, laptop agent, hub backend, task manager and remote actions, mobile app v1 | Done |
| 2 | 6–10 | **Brain and voice** | Android agent, MCP + brain, voice pipeline, scenes and security pass, evaluation | Done |
| 3 | 11–15 | **Life tracker** | Basket and notes RAG, routines and check-ins, vision + OCR + nightly batch, reports and evaluation, launch | Done |

Daily log: [docs/progress.md](docs/progress.md). Choices and their reasons: [docs/design/decisions.md](docs/design/decisions.md). What went well and what did not:
[docs/results/retrospective.md](docs/results/retrospective.md).

**Next:** correct the foods of a meal by hand, tokens that expire, an assistant that remembers the question before.

</details>

## 🙏 Credits

- **Lion:** "Panthera spelaea" by Joanna Kobierska, lion base by Ken Barthelmey, CC BY. Splat version by
  [Three Blocks](https://threejs-blocks.com/license/). Re-lit and animated for Nexus.
- **Font:** Host Grotesk, SIL Open Font License 1.1 ([licence](mobile/assets/fonts/OFL.txt)). **Icons:** Lucide, ISC.
- **Narrator of the film:** [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M), an open voice model, Apache 2.0. It ran on my laptop, like
  everything else.

**Licence:** the code is [MIT](LICENSE). Use it, change it, have fun.
