<#
.SYNOPSIS
    Set up Nexus on this computer: check it, install the packages, make .env, get the AI models.

.DESCRIPTION
    Double-click "Set up Nexus.cmd" to run it. It is safe to run again: finished steps are skipped.
    It changes only this folder and the model folders in your user profile. It installs no
    programs: if one is missing, it says which, and where to get it.

.EXAMPLE
    .\scripts\setup\setup.ps1 -Check      # only look, change nothing
    .\scripts\setup\setup.ps1             # everything
    .\scripts\setup\setup.ps1 -NoModels   # without the AI (devices only, about 1 GB)
#>
param(
    [switch]$Check,
    [switch]$NoModels
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$VenvPython = Join-Path $RepoRoot ".venv\Scripts\python.exe"
$script:Missing = 0

function Show-Good([string]$Text) { Write-Host "  [ok]   $Text" }
function Show-Note([string]$Text) { Write-Host "  [note] $Text" }
function Show-Missing([string]$Text) { Write-Host "  [miss] $Text"; $script:Missing++ }

function Test-Python([string[]]$Command) {
    # Python 3.11 to 3.13: the AI packages have no builds for newer ones yet.
    $rest = @($Command | Select-Object -Skip 1)
    try { $version = & $Command[0] @rest -c "import sys; print('%d.%d' % sys.version_info[:2])" 2>$null }
    catch { return $null }
    if ($LASTEXITCODE -eq 0 -and $version -in "3.11", "3.12", "3.13") { return $version }
    return $null
}

function Invoke-Step([string]$Name, [string[]]$Arguments) {
    Write-Host "`n$Name"
    & $VenvPython @Arguments
    if ($LASTEXITCODE -ne 0) { Write-Host "`nStopped at: $Name. The lines above say why."; exit 1 }
}

Write-Host "`n1. Is this computer ready?"
# What is built in, not what Windows can use: a graphics chip in the processor keeps 1 or 2 GB.
$memory = [math]::Round((Get-CimInstance Win32_PhysicalMemory | Measure-Object Capacity -Sum).Sum / 1GB)
if ($memory -ge 16) { Show-Good "$memory GB of memory" }
else { Show-Note "$memory GB of memory. 16 GB is what we tested, less can be tight for the AI" }

$free = [math]::Round((Get-Item $RepoRoot).PSDrive.Free / 1GB)
$need = if ($NoModels) { 2 } else { 15 }
if ($free -ge $need) { Show-Good "$free GB free on the disk" }
else { Show-Missing "Only $free GB free on the disk. Nexus needs about $need GB" }

$card = $null
if (Get-Command nvidia-smi -ErrorAction SilentlyContinue) {
    $card = (& nvidia-smi --query-gpu=name,memory.total --format=csv,noheader | Select-Object -First 1)
}
if ($card) { Show-Good "Graphics card: $card" }
else { Show-Note "No NVIDIA graphics card. It works, but slower: see docs\guides\computer.md" }

$python = $null
foreach ($try in @("py", "-3.11"), @("py", "-3.12"), @("py", "-3.13"), @("python")) {
    $version = Test-Python $try
    if ($version) { $python = $try; Show-Good "Python $version"; break }
}
if (-not $python) { Show-Missing "Python 3.11, 3.12 or 3.13: https://www.python.org/downloads/" }

if (-not $NoModels) {
    if (Get-Command ollama -ErrorAction SilentlyContinue) {
        try { Invoke-RestMethod "http://127.0.0.1:11434/api/version" -TimeoutSec 5 | Out-Null; Show-Good "Ollama is running" }
        catch { Show-Missing "Ollama is installed but not running. Start it from the Start menu" }
    }
    else { Show-Missing "Ollama: https://ollama.com/download" }
}
if ((Get-Command tailscale -ErrorAction SilentlyContinue) -or (Test-Path "$env:ProgramFiles\Tailscale")) { Show-Good "Tailscale" }
else { Show-Note "Tailscale is not installed. The phone needs it later: https://tailscale.com/download" }

$user = Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($user) { Show-Note "Port 8000 is in use by $((Get-Process -Id $user.OwningProcess).ProcessName). Fine if that is Nexus itself" }
if ($RepoRoot.Length -gt 60) { Show-Note "This folder has a long path. If an AI package does not load, use C:\dev\nexus" }

if ($script:Missing) { Write-Host "`nPlease get the [miss] things first, then run this again."; exit 1 }
if ($Check) { Write-Host "`nReady. Run it without -Check to set Nexus up."; exit 0 }

if (-not (Test-Path $VenvPython)) {
    Write-Host "`n2. Making a Python folder just for Nexus (.venv)"
    $rest = @($python | Select-Object -Skip 1)
    & $python[0] @rest -m venv (Join-Path $RepoRoot ".venv")
    if ($LASTEXITCODE -ne 0) { exit 1 }
}
Push-Location $RepoRoot
try {
    $list = if ($NoModels) { "requirements.txt" } else { "requirements-ai.txt" }
    Invoke-Step "3. Installing the packages (5 to 15 minutes the first time, a lot of text is normal)" @("-m", "pip", "install", "--disable-pip-version-check", "-r", $list)
    Invoke-Step "4. Making your settings (.env)" @("scripts\setup\make_env.py")
    if (-not $NoModels) { Invoke-Step "5. Getting the AI models (about 6 GB the first time)" @("scripts\setup\download_models.py", "--core") }
}
finally { Pop-Location }

Write-Host @"

Nexus is ready on this computer. What only you can do:
  1. Double-click "Start Nexus.cmd".
  2. Install Tailscale here and on the phone, and sign in to the same account on both.
     Then add the firewall rule: docs\guides\setup-tailscale.md, part 5.
  3. Put the Nexus app on the phone (see README, "The phone app").
  4. Double-click "Pair a phone.cmd" and scan the code in the app.
"@
