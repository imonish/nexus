<#
.SYNOPSIS
    Start the Nexus agent automatically when you sign in to this laptop (NX-405).

.DESCRIPTION
    Registers a Windows Task Scheduler task, "Nexus Agent", that runs at your logon:
        .venv\Scripts\pythonw.exe -m agents.windows --log-file logs\agent.log
    pythonw runs it without a window; the log goes to logs\agent.log (1 MB, 3 old copies).
    If the agent stops, Windows starts it again after 1 minute. It keeps running on battery.

    Why a logon task and not a Windows service: a service runs in a hidden session, so the
    "open app" action could never show a window on your screen. A logon task runs as you,
    on your desktop. It needs no administrator rights.

    Before you run it: .env must hold this laptop's AGENT_DEVICE_ID and AGENT_TOKEN
    (from scripts\pair_device.py on the hub) and AGENT_HUB_URL.

.PARAMETER Uninstall
    Stop the agent and remove the task.

.PARAMETER DryRun
    Only check the setup and print what would be registered.

.EXAMPLE
    .\scripts\install_agent_task.ps1
.EXAMPLE
    .\scripts\install_agent_task.ps1 -Uninstall
#>
param(
    [switch]$Uninstall,
    [switch]$DryRun
)

$ErrorActionPreference = "Stop"
$TaskName = "Nexus Agent"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$Pythonw = Join-Path $RepoRoot ".venv\Scripts\pythonw.exe"
$EnvFile = Join-Path $RepoRoot ".env"
$LogFile = Join-Path $RepoRoot "logs\agent.log"
$User = "$env:USERDOMAIN\$env:USERNAME"

if ($Uninstall) {
    if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
        Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
        Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
        Write-Host "Removed the '$TaskName' task. The agent no longer starts at logon."
    }
    else {
        Write-Host "There is no '$TaskName' task."
    }
    exit 0
}

# ---- check the setup, without printing any secret ----
$Problems = @()
if (-not (Test-Path $Pythonw)) {
    $Problems += "No $Pythonw. Create the environment: python -m venv .venv; .\.venv\Scripts\python.exe -m pip install -r requirements-agent.txt"
}
if (-not (Test-Path $EnvFile)) {
    $Problems += "No .env in $RepoRoot. Copy .env.example to .env and fill in the AGENT_ lines."
}
else {
    $EnvText = Get-Content $EnvFile -Raw
    if ($EnvText -notmatch '(?m)^AGENT_TOKEN=\S+') {
        $Problems += "AGENT_TOKEN is empty in .env. On the hub run: scripts\pair_device.py <this laptop's name>"
    }
    if ($EnvText -notmatch '(?m)^AGENT_HUB_URL=ws') {
        $Problems += "AGENT_HUB_URL is not set in .env, e.g. ws://<Legion's Tailscale name>:8000/ws/agent"
    }
}
if ($Problems) {
    $Problems | ForEach-Object { Write-Host "Problem: $_" -ForegroundColor Red }
    exit 1
}

$Action = New-ScheduledTaskAction -Execute $Pythonw `
    -Argument "-m agents.windows --log-file `"$LogFile`"" -WorkingDirectory $RepoRoot
$Trigger = New-ScheduledTaskTrigger -AtLogOn -User $User
$Settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) `
    -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
$Principal = New-ScheduledTaskPrincipal -UserId $User -LogonType Interactive -RunLevel Limited

if ($DryRun) {
    Write-Host "Setup looks fine. Would register '$TaskName' for $User :"
    Write-Host "  run:  $Pythonw -m agents.windows --log-file `"$LogFile`""
    Write-Host "  in:   $RepoRoot"
    Write-Host "  when: at logon; restart after 1 minute if it stops; also on battery"
    exit 0
}

Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger `
    -Settings $Settings -Principal $Principal -Force `
    -Description "Nexus laptop agent: reports status to the hub and answers its commands." | Out-Null
Start-ScheduledTask -TaskName $TaskName
Start-Sleep -Seconds 3
Write-Host "Registered '$TaskName': it starts at every logon, and is running now (state: $((Get-ScheduledTask -TaskName $TaskName).State))."
Write-Host "Log: $LogFile"
Write-Host "Remove it with: .\scripts\install_agent_task.ps1 -Uninstall"
