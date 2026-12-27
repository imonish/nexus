# agents/windows/

The laptop agent. It runs on each Windows laptop (the Legion and the Yoga), reads the
laptop's status with `psutil`, and sends it to the hub every 5 seconds over one WebSocket
that stays open. Since Day 4 it also does what the hub asks on that same connection: list
every process, close one, or open an allowed app.

| File | What it does | Ticket |
|------|--------------|--------|
| `collector.py` | Reads CPU, RAM, disk, battery, uptime and the busiest processes | NX-201, NX-202 |
| `agent.py` | Connects to the hub, sends a report every 5 s, answers commands, reconnects when the hub is away | NX-203, NX-204, NX-402 |
| `actions.py` | Lists processes, closes one, opens an app from `AGENT_APPS`, with its own safety checks | NX-401, NX-402 |
| `config.py` | Settings from `.env`; every key starts with `AGENT_` | |
| `__main__.py` | Lets you start it with `python -m agents.windows` | |

The message it sends, `StatusReport`, is defined once in [`hub/devices/protocol.py`](../../hub/devices/protocol.py)
and shared with the hub. Tests: `tests/test_agent_*.py`. Design choices:
[ADR-003](../../docs/design/decisions.md#adr-003-agents-keep-one-websocket-open-to-the-hub) (the
connection) and [ADR-005](../../docs/design/decisions.md#adr-005-random-device-tokens-stored-hashed-in-sqlite)
(the tokens).

## What it sends

One JSON message every 5 seconds, about 1.4 KB:

- CPU use of the whole CPU, number of cores, RAM, disk use of the Windows drive, uptime;
- battery: percent, plugged in or not, minutes left (no battery section on a PC without one);
- how many processes are running, and the 15 busiest: name, PID, CPU % and memory.

"Busiest" means highest CPU first, then most memory. Process CPU is a share of the whole
CPU, as in Task Manager, not a share of one core.

## What it does when the hub asks (Day 4)

| Command | What the agent does | Its own safety checks |
|---------|---------------------|-----------------------|
| `list_processes` | Sends every running process: name, PID, CPU %, memory | none needed |
| `kill_process` | Ends the process at once, like Task Manager's "End task" (unsaved work in it is lost) | Never a Windows system process or the agent itself; only if the PID still has the name you saw (Windows reuses PIDs) |
| `open_app` | Opens an app, like a double-click | Only names in this laptop's `AGENT_APPS`; the hub sends a name, never a path or a command |

The hub asks you to confirm before it sends `kill_process` (NX-403), and logs every step.
The agent checks again anyway: if the hub were ever tricked, the laptop still says no.

`AGENT_APPS` in `.env` lists the apps the hub may open here, as `name=program` pairs split by
`;`. The program can be an `.exe` on the PATH, a full path, or a URI:

```
AGENT_APPS=notepad=notepad.exe;calculator=calc.exe;chrome=C:\Program Files\Google\Chrome\Application\chrome.exe;settings=ms-settings:
```

## Set up a laptop

### 1. Install (the Legion already has everything)

On the Yoga, by hand:

- [ ] Install Python 3.11 or newer from <https://www.python.org/downloads/> (tick
      "Add python.exe to PATH") and Git from <https://git-scm.com/download/win>.
- [ ] Clone the repo to a short path and install only what the agent needs (5 packages, 36 MB):

  ```powershell
  git clone https://github.com/imonish/nexus.git C:\dev\nexus
  cd C:\dev\nexus
  python -m venv .venv
  .\.venv\Scripts\python.exe -m pip install -r requirements-agent.txt
  Copy-Item .env.example .env
  ```

- [ ] Tailscale on both laptops, and the firewall rule on the Legion:
      [docs/guides/setup-tailscale.md](../../docs/guides/setup-tailscale.md).

### 2. Pair it with the hub

On the **Legion** (the hub), for each laptop:

```powershell
.\.venv\Scripts\python.exe scripts\devices\pair_device.py yoga
```

It records the laptop in the hub's database and prints two lines, `AGENT_DEVICE_ID=yoga` and
`AGENT_TOKEN=...`. The token is shown only this once (the hub keeps just its hash). Put the two
lines in **that laptop's** `.env`, and set where the hub is:

| Laptop | `AGENT_HUB_URL` |
|--------|-----------------|
| Legion (the hub is on the same machine) | `ws://127.0.0.1:8000/ws/agent` |
| Yoga (through Tailscale) | `ws://<Legion's Tailscale name>:8000/ws/agent` |

The token works like a password for that laptop: keep it out of git, screenshots and chats.
If one leaks, or is lost, pair that laptop again with `--replace`: its old token stops working
at once, and the other devices are not affected (ADR-005). To unpair a laptop completely, use
`DELETE /devices/<id>` in the API docs (<http://localhost:8000/docs>).

### 3. Run it

```powershell
.\scripts\run_agent.ps1
```

It logs `Connected to ws://... as yoga`. Stop it with Ctrl+C. To watch what the hub receives,
run this on the Legion (it redraws every 5 seconds; leave out `--watch` to print once):

```powershell
.\.venv\Scripts\python.exe scripts\devices\show_devices.py --watch
```

### 4. Start it automatically at logon (NX-405)

Once step 3 works, let Windows start the agent every time you sign in, with no window:

```powershell
.\scripts\setup\install_agent_task.ps1 -DryRun   # checks .venv and .env, changes nothing
.\scripts\setup\install_agent_task.ps1           # registers the "Nexus Agent" task and starts it
```

- It is a Task Scheduler task that runs **as you, at logon**. Not a Windows service: a
  service runs in a hidden session, so "open app" could never show a window on your screen.
  It needs no administrator rights.
- Windows looks once a minute whether the agent still runs, and starts it again if not. It keeps running on battery.
- Its log is `logs\agent.log` (rolls over at 1 MB, keeps 3 old files).
- Check it: `Get-ScheduledTask "Nexus Agent"`. Remove it: `.\scripts\setup\install_agent_task.ps1 -Uninstall`.
- Stop `run_agent.ps1` first if it is running, or the laptop connects twice.

### On the Yoga, by hand (checklist)

- [ ] Put the repo at a short path **outside OneDrive**, e.g. `C:\dev\nexus`. (If the Yoga
      synced the Legion's OneDrive folder, both laptops would share one `.env` and one token.)
- [ ] Step 1: Python, the `.venv` with `requirements-agent.txt`, and `.env` from `.env.example`.
- [ ] Tailscale on the Yoga, signed in to the same account (NX-104).
- [ ] On the Legion: `.\.venv\Scripts\python.exe scripts\devices\pair_device.py yoga`; copy the two
      lines into the **Yoga's** `.env`, plus `AGENT_HUB_URL=ws://<Legion's Tailscale name>:8000/ws/agent`.
- [ ] On the Yoga: `.\scripts\run_agent.ps1` until it says `Connected`, then Ctrl+C.
- [ ] On the Yoga: `.\scripts\setup\install_agent_task.ps1`. Sign out and in again; on the Legion,
      `show_devices.py` should show `yoga (online, ...)`.

## When something goes wrong

| The agent says | What it means | What to do |
|----------------|---------------|------------|
| `AGENT_TOKEN is not set` (exit code 2) | This laptop is not paired | Step 2 |
| `The hub refused this agent (HTTP 403)` (exit code 1) | Wrong token for this device name, the device was removed, or it was paired again | Pair it again with `--replace` (step 2) |
| `connect failed; reconnecting in 4.0 seconds` | The hub is not running, or not reachable | Start the hub; the agent connects by itself. On the Yoga, check Tailscale |
| `Lost the hub (...); reconnecting` | The hub stopped, or the network dropped | Nothing: it reconnects when the hub is back |
| `'x' is not in AGENT_APPS on this laptop` | The hub asked to open an app this laptop does not allow | Add it to `AGENT_APPS` in this laptop's `.env` and restart the agent |
| `PID 1234 is now ..., not ...; refresh the list` | The program closed and Windows gave its PID to another one | Refresh the process list and try again |
| `Windows did not allow closing ...` | It runs as administrator or as a system service | Nothing: the agent runs without admin rights on purpose |

## Cost

Measured on the Legion: about 8% of one CPU core (0.5% of the whole 16-core CPU) and 39 MB of
RAM. Almost all of it is the process list. Windows refuses direct access to about 150 of the
~265 processes (system services), and psutil reads each of those through a slower fallback,
about 3 ms each. Sending the process list less often would cut this (ADR-003).
