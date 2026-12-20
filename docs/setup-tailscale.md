# Tailscale setup checklist (NX-104)

Goal: the Legion, the Yoga and the Android phone can reach each other on a private network,
and the phone can open the hub's `/health` page from anywhere, without opening any router port.

These steps are done by hand. Tick them off as you go.

---

## 1. Install Tailscale on all three devices

Use **the same account** on every device (Google, Microsoft or GitHub login).

- [ ] **Legion (hub):** install from <https://tailscale.com/download/windows>,
      or in PowerShell: `winget install --id Tailscale.Tailscale -e`. Sign in from the tray icon.
- [ ] **Yoga:** same as the Legion.
- [ ] **Android phone:** install **Tailscale** from the Play Store, sign in, and accept the VPN prompt.
- [ ] Open the admin console <https://login.tailscale.com/admin/machines> and check all three
      devices show as **Connected**.
- [ ] In the admin console, under **DNS**, make sure **MagicDNS** is on (it is on by default
      for new accounts). It lets you use names like `legion` instead of IP addresses.

> Tip: in the admin console you can rename each machine (`...` menu → Edit machine name),
> for example to `legion`, `yoga` and `phone`. Short names are easier to type.

## 2. Find each device's Tailscale IP and MagicDNS name

On the Legion or the Yoga, in PowerShell:

```powershell
tailscale status
tailscale ip -4
```

`tailscale status` lists every device with its `100.x.y.z` IP and name. Write them down:

| Device | Tailscale IP | MagicDNS name | Full name |
|--------|--------------|---------------|-----------|
| Legion | `100.___.___.___` | `________` | `________.<tailnet>.ts.net` |
| Yoga   | `100.___.___.___` | `________` | `________.<tailnet>.ts.net` |
| Phone  | `100.___.___.___` | `________` | `________.<tailnet>.ts.net` |

On the phone, the Tailscale app shows the same list.

## 3. Test from the Yoga: ping the Legion

```powershell
ping <legion-tailscale-name>
```

If plain `ping` times out, that is usually Windows Firewall on the Legion blocking ping, not a
Tailscale problem. Tailscale has its own ping that works regardless:

```powershell
tailscale ping <legion-tailscale-name>
```

`pong from ...` means the two laptops can see each other. "via DERP" means traffic is relayed;
"direct" means peer to peer. Both work.

## 4. Test from the phone: open the hub's health page

1. On the Legion, start the hub (step 5 must be done first so the phone is allowed in):

   ```powershell
   .\scripts\run_hub.ps1
   ```

2. Check it locally on the Legion: open <http://localhost:8000/health>.
3. On the phone, with Tailscale **on**, open in the browser:

   ```
   http://<legion-tailscale-name>:8000/health
   ```

   Type the full `http://` so the browser does not turn it into a web search.
   If the name does not resolve, use the IP instead: `http://100.x.y.z:8000/health`.

- [ ] You see `{"status":"ok","service":"nexus-hub","version":"0.1.0"}` on the phone.

## 5. Windows Firewall: allow port 8000 on the Tailscale interface only

The hub listens on `0.0.0.0` (every network interface), so the firewall decides who gets in.
This rule lets in TCP port 8000 **only** when it arrives on the Tailscale adapter **and** comes
from a Tailscale address (`100.64.0.0/10`). Home Wi-Fi, café Wi-Fi and the internet stay blocked.

Run once on the Legion in an **Administrator** PowerShell:

```powershell
New-NetFirewallRule -DisplayName "Nexus Hub (Tailscale only)" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8000 -InterfaceAlias "Tailscale" -RemoteAddress 100.64.0.0/10 -Profile Any
```

Check it:

```powershell
Get-NetFirewallRule -DisplayName "Nexus Hub (Tailscale only)" | Get-NetFirewallPortFilter
```

Remove it later if needed:

```powershell
Remove-NetFirewallRule -DisplayName "Nexus Hub (Tailscale only)"
```

**The Python pop-up.** The first time the hub listens on `0.0.0.0`, Windows may show
"Windows Defender Firewall has blocked some features of Python". Whatever you click there, Windows
creates extra rules for `python.exe`: **Allow** opens every port Python uses on that network type,
and **Cancel** creates **Block** rules, which beat our Allow rule. If the phone cannot connect after
that pop-up, list the Python rules and remove the ones Windows made:

```powershell
Get-NetFirewallRule -Direction Inbound | Where-Object DisplayName -like "*python*" | Select-Object DisplayName, Action, Profile, Enabled
```

Read the list first. If it shows only the rules Windows just made for the pop-up (usually named
`python.exe` or `Python`), remove them in an **Administrator** PowerShell:

```powershell
Get-NetFirewallRule -Direction Inbound | Where-Object DisplayName -like "*python*" | Remove-NetFirewallRule
```

If the list also has Python rules you want to keep (for example from another project), remove
only the pop-up ones by name instead: `Remove-NetFirewallRule -DisplayName "<exact name>"`.

- [ ] Firewall rule created.
- [ ] Phone test in step 4 passes.

## 6. Why Tailscale instead of port forwarding

Port forwarding opens a port on the home router, so **anyone on the internet** can try to
connect to the hub, and every bug in it becomes reachable by attackers. Tailscale instead builds
a private, encrypted network (WireGuard) between **only our own signed-in devices**:

- **No open ports:** the router stays closed. Devices connect outward to each other, so it also
  works behind college or mobile networks where you cannot forward ports at all.
- **Encrypted:** all traffic between devices is end-to-end encrypted by WireGuard.
- **Only our devices:** a device must be signed in to our account to join. Strangers cannot
  even see that the hub exists.
- **Stable names:** MagicDNS names and `100.x` IPs stay the same when Wi-Fi networks change.

The hub still has its own pairing tokens (since Day 2, ADR-004). Tailscale decides *which devices can
reach* the hub; pairing tokens decide *which devices the hub trusts*. Two layers of defence.
