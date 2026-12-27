# Instructions for AI coding agents (Codex, Claude Code and others)

Nexus is a personal AI hub: a Windows computer runs the server and all AI models, an Android app is the remote
control. If somebody asks you to **set up, install or run Nexus**, follow this file from top to bottom. If they ask
you to change the code, jump to [Changing the code](#changing-the-code).

## Rules

1. **Never show secrets.** Do not print or paste `.env`, `PAIRING_SECRET`, `AGENT_TOKEN`, a pairing code or its QR
   code. The setup writes them into `.env` by itself, so you never need to read them.
2. **Never open a router port** and do not turn the firewall off. The phone comes in through Tailscale only.
3. **Ask before you install a program** (Python, Ollama, Tailscale) or change the firewall. Say what it is and where
   it comes from.
4. **Some steps belong to the person:** signing in to an account, everything on the phone, scanning the code. Tell
   them what to do in one or two simple sentences, then wait.
5. Talk in simple words. After each step, say in one line what works now.

## Set it up

Windows 10 or 11, and PowerShell. Use a short folder such as `C:\dev\nexus`.

**Step 1. Get the code** (skip this if you are already inside the project):

```powershell
git clone https://github.com/imonish/nexus.git C:\dev\nexus
cd C:\dev\nexus
```

**Step 2. Check the computer.** This changes nothing:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup\setup.ps1 -Check
```

`[miss]` must be fixed first, `[note]` is only good to know. No graphics card? It still works, only slower: show
the person the table in [docs/guides/computer.md](docs/guides/computer.md).

**Step 3. Set it up.** It downloads about 7 GB, so tell the person it can take a while, and give the command a
long time limit. It is safe to run again, finished parts are skipped:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup\setup.ps1
```

`-NoModels` leaves the AI out: only devices and the remote control, about 1 GB.

**Step 4. Start it.** Two programs that keep running, so start each in the background or in its own window:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\run_hub.ps1
```

```powershell
powershell -ExecutionPolicy Bypass -File scripts\run_agent.ps1
```

**Step 5. Check that it works:**

```powershell
Invoke-RestMethod http://127.0.0.1:8000/health
.\.venv\Scripts\python.exe scripts\devices\show_devices.py
```

Right: the first says `status: ok`, the second shows this computer as online. With the AI models, also run
`.\.venv\Scripts\python.exe scripts\evaluate\benchmark.py` (one to five minutes) and tell the person how fast their
computer is.

**Step 6. The phone.** These steps are for the person:

1. Install Tailscale on the computer and on the phone, and sign in to the same account on both.
2. On the computer, allow the phone in: the one firewall command in
   [docs/guides/setup-tailscale.md](docs/guides/setup-tailscale.md), part 5. It needs an administrator window.
3. On the phone, open <https://github.com/imonish/nexus> and download `nexus.apk` ("The phone app" in the README says how).
4. Double-click `Pair a phone.cmd` and scan the code inside the app.

**Step 7, only if they want it: start Nexus at every sign-in.** Ask first, because it adds two scheduled tasks:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup\install_hub_task.ps1
powershell -ExecutionPolicy Bypass -File scripts\setup\install_agent_task.ps1
```

## If something is wrong

| What you see | What to do |
|---|---|
| `running scripts is disabled on this system` | Start the script with `powershell -ExecutionPolicy Bypass -File ...`, as above |
| Port 8000 is in use | Another program has it. Ask the person to close it, or set another `HUB_PORT` **and** the same port in `AGENT_HUB_URL` |
| The computer shows as offline | Is the agent running? Its window says why it cannot connect |
| "The brain is not running" | Start Ollama, then ask again |
| An AI package does not load, with a very long path in the error | Move the project to a short folder such as `C:\dev\nexus`, delete `.venv`, run step 3 again |
| The phone cannot reach the computer | Is Tailscale on, on both? Is the firewall rule there? Plain home Wi-Fi is refused on purpose |
| The photo model is very slow | It needs about 4 GB of graphics memory. Without a card, photos are read at night anyway |

More about each model: [docs/guides/models.md](docs/guides/models.md).

## Changing the code

- What is where: the table "Where is what?" in [README.md](README.md). Why it is built this way:
  [docs/design/decisions.md](docs/design/decisions.md).
- Python: type hints, Pydantic models, `logging` instead of `print`, settings only in `hub/config.py`. Every feature
  gets a test.
- Before you say it is done:

```powershell
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\python.exe -m ruff check .
.\.venv\Scripts\python.exe -m ruff format --check .
```

- For the phone app, in `mobile\`: `npm install` once, then `npm test`, `npm run typecheck` and `npm run lint`.
- Risky actions (closing a program, shutting down, deleting) always need the person's confirmation in the app, and
  every action goes into the audit log. Do not add a way around that.
