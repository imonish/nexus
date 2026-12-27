<#
.SYNOPSIS
    Start the Nexus hub automatically when you sign in to the Legion.

.DESCRIPTION
    Registers a Windows Task Scheduler task, "Nexus Hub", that runs at your logon:
        .venv\Scripts\pythonw.exe -m hub --log-file logs\hub.log
    pythonw runs it without a window; the log goes to logs\hub.log (1 MB, 3 old copies).
    Windows looks once a minute whether the hub still runs, and starts it again if not. It keeps
    running on battery. To stop it for a while: Disable-ScheduledTask "Nexus Hub", then
    Stop-ScheduledTask "Nexus Hub"; Enable-ScheduledTask "Nexus Hub" brings it back.
    Ollama starts by itself at logon; if it is late, the brain is loaded at the first question.

    It needs no administrator rights. Stop a hub that runs in a window first (Ctrl+C there).

.PARAMETER Uninstall
    Stop the hub and remove the task.

.PARAMETER DryRun
    Only check the setup and print what would be registered.

.EXAMPLE
    .\scripts\setup\install_hub_task.ps1
.EXAMPLE
    .\scripts\setup\install_hub_task.ps1 -Uninstall
#>
param(
    [switch]$Uninstall,
    [switch]$DryRun
)

$ErrorActionPreference = "Stop"
$TaskName = "Nexus Hub"
$RepoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$Pythonw = Join-Path $RepoRoot ".venv\Scripts\pythonw.exe"
$EnvFile = Join-Path $RepoRoot ".env"
$LogFile = Join-Path $RepoRoot "logs\hub.log"
$User = "$env:USERDOMAIN\$env:USERNAME"

if ($Uninstall) {
    if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
        Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
        Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
        Write-Host "Removed the '$TaskName' task. The hub no longer starts at logon."
    }
    else {
        Write-Host "There is no '$TaskName' task."
    }
    exit 0
}

# ---- check the setup, without printing any secret ----
$Problems = @()
if (-not (Test-Path $Pythonw)) {
    $Problems += "No $Pythonw. Create the environment: python -m venv .venv; .\.venv\Scripts\python.exe -m pip install -r requirements.txt"
}
if (-not (Test-Path $EnvFile)) {
    $Problems += "No .env in $RepoRoot. Copy .env.example to .env and set PAIRING_SECRET."
}
elseif ((Get-Content $EnvFile -Raw) -notmatch '(?m)^PAIRING_SECRET=(?!change-me)\S+') {
    $Problems += "PAIRING_SECRET is not set in .env (.env.example says how to make one)."
}
$Port = 8000
if (Get-Content $EnvFile -ErrorAction SilentlyContinue | Where-Object { $_ -match '^HUB_PORT=(\d+)' }) { $Port = [int]$Matches[1] }
if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) {
    $Problems += "Something already listens on port $Port, probably a hub in a window. Stop it first (Ctrl+C there)."
}
if ($Problems -and -not $DryRun) {
    $Problems | ForEach-Object { Write-Host "Problem: $_" -ForegroundColor Red }
    exit 1
}
$Problems | ForEach-Object { Write-Host "To fix first: $_" -ForegroundColor Yellow }

$Action = New-ScheduledTaskAction -Execute $Pythonw `
    -Argument "-m hub --log-file `"$LogFile`"" -WorkingDirectory $RepoRoot
# The second trigger brings it back after a crash. Task Scheduler's own "restart if the task fails" does
# not: it only helps when the program could not be started. IgnoreNew keeps it to one at a time.
$Triggers = @(
    (New-ScheduledTaskTrigger -AtLogOn -User $User),
    (New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 1))
)
$Settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero)
$Principal = New-ScheduledTaskPrincipal -UserId $User -LogonType Interactive -RunLevel Limited

if ($DryRun) {
    Write-Host "Would register '$TaskName' for $User :"
    Write-Host "  run:  $Pythonw -m hub --log-file `"$LogFile`""
    Write-Host "  in:   $RepoRoot"
    Write-Host "  when: at logon; started again within a minute if it stops; also on battery"
    exit 0
}

Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Triggers `
    -Settings $Settings -Principal $Principal -Force `
    -Description "Nexus hub: the phone app and the laptop agents talk to it." | Out-Null
Start-ScheduledTask -TaskName $TaskName
Start-Sleep -Seconds 3
Write-Host "Registered '$TaskName': it starts at every logon, and is running now (state: $((Get-ScheduledTask -TaskName $TaskName).State))."
Write-Host "Log: $LogFile"
Write-Host "Remove it with: .\scripts\setup\install_hub_task.ps1 -Uninstall"
