# agents/windows/

The laptop agent. It runs on each Windows laptop (the Legion and the Yoga), reads the
laptop's status with `psutil`, and sends it to the hub every 5 seconds over one WebSocket
that stays open.

| File | What it does | Ticket |
|------|--------------|--------|
| `collector.py` | Reads CPU, RAM, disk, battery, uptime and the busiest processes | NX-201, NX-202 |
| `agent.py` | Connects to the hub, sends a report every 5 s, reconnects when the hub is away | NX-203, NX-204 |
| `config.py` | Settings from `.env`; every key starts with `AGENT_` | |
| `__main__.py` | Lets you start it with `python -m agents.windows` | |

The message it sends, `StatusReport`, is defined once in [`hub/protocol.py`](../../hub/protocol.py)
and shared with the hub. Tests: `tests/test_agent_*.py`. Design choices:
[ADR-003](../../docs/decisions.md#adr-003-agents-keep-one-websocket-open-to-the-hub) (the
connection) and [ADR-004](../../docs/decisions.md#adr-004-per-device-pairing-tokens-made-with-hmac)
(the tokens).

## What it sends

One JSON message every 5 seconds, about 1.4 KB:

- CPU use of the whole CPU, number of cores, RAM, disk use of the Windows drive, uptime;
- battery: percent, plugged in or not, minutes left (no battery section on a PC without one);
- how many processes are running, and the 15 busiest: name, PID, CPU % and memory.

"Busiest" means highest CPU first, then most memory. Process CPU is a share of the whole
CPU, as in Task Manager, not a share of one core.

## Set up a laptop

### 1. Install (the Legion already has everything)

On the Yoga, by hand:

- [ ] Install Python 3.11 or newer from <https://www.python.org/downloads/> (tick
      "Add python.exe to PATH") and Git from <https://git-scm.com/download/win>.
- [ ] Clone the repo to a short path and install only what the agent needs (5 packages, 36 MB):

  ```powershell
  git clone https://github.com/<your-account>/nexus.git C:\dev\nexus
  cd C:\dev\nexus
  python -m venv .venv
  .\.venv\Scripts\python.exe -m pip install -r requirements-agent.txt
  Copy-Item .env.example .env
  ```

- [ ] Tailscale on both laptops, and the firewall rule on the Legion:
      [docs/setup-tailscale.md](../../docs/setup-tailscale.md).

### 2. Pair it with the hub

On the **Legion** (the hub), once for all devices, put a long random secret in `.env` as
`PAIRING_SECRET=...`, then restart the hub. Make the secret with:

```powershell
.\.venv\Scripts\python.exe -c "import secrets; print(secrets.token_urlsafe(32))"
```

Then, for each laptop, still on the Legion:

```powershell
.\.venv\Scripts\python.exe scripts\pair_device.py yoga
```

It prints two lines, `AGENT_DEVICE_ID=yoga` and `AGENT_TOKEN=...`. Put them in **that laptop's**
`.env`, and set where the hub is:

| Laptop | `AGENT_HUB_URL` |
|--------|-----------------|
| Legion (the hub is on the same machine) | `ws://127.0.0.1:8000/ws/agent` |
| Yoga (through Tailscale) | `ws://<Legion's Tailscale name>:8000/ws/agent` |

The token works like a password for that laptop: keep it out of git, screenshots and chats.
If one leaks, change `PAIRING_SECRET` and pair every device again.

### 3. Run it

```powershell
.\scripts\run_agent.ps1
```

It logs `Connected to ws://... as yoga`. Stop it with Ctrl+C. To watch what the hub receives,
run this on the Legion (it redraws every 5 seconds; leave out `--watch` to print once):

```powershell
.\.venv\Scripts\python.exe scripts\show_devices.py --watch
```

## When something goes wrong

| The agent says | What it means | What to do |
|----------------|---------------|------------|
| `AGENT_TOKEN is not set` (exit code 2) | This laptop is not paired | Step 2 |
| `The hub refused this agent (HTTP 403)` (exit code 1) | Wrong token for this device name, or the hub's `PAIRING_SECRET` changed | Pair it again (step 2) |
| `connect failed; reconnecting in 4.0 seconds` | The hub is not running, or not reachable | Start the hub; the agent connects by itself. On the Yoga, check Tailscale |
| `Lost the hub (...); reconnecting` | The hub stopped, or the network dropped | Nothing: it reconnects when the hub is back |

## Cost

Measured on the Legion: about 8% of one CPU core (0.5% of the whole 16-core CPU) and 39 MB of
RAM. Almost all of it is the process list. Windows refuses direct access to about 150 of the
~265 processes (system services), and psutil reads each of those through a slower fallback,
about 3 ms each. Sending the process list less often would cut this (ADR-003).
