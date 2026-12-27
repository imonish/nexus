<#
.SYNOPSIS
    Start the Nexus hub (FastAPI + uvicorn) from the repo's virtual environment.

.EXAMPLE
    .\scripts\run_hub.ps1                      # 0.0.0.0:8000, reachable over Tailscale
    .\scripts\run_hub.ps1 -Reload              # restart automatically when code changes
    .\scripts\run_hub.ps1 -BindHost 127.0.0.1  # this laptop only
#>
param(
    # Not called -Host because $Host is a built-in PowerShell variable.
    [string]$BindHost = "0.0.0.0",
    [int]$Port = 8000,
    [switch]$Reload
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$VenvPython = Join-Path $RepoRoot ".venv\Scripts\python.exe"

if (-not (Test-Path $VenvPython)) {
    Write-Error "No virtual environment at $RepoRoot\.venv. Create it first: python -m venv .venv; .\.venv\Scripts\python.exe -m pip install -r requirements.txt"
    exit 1
}

# Running the venv's own python.exe is the same as activating the venv,
# but it does not change PATH or the prompt of the shell you started from.
$UvicornArgs = @("-m", "uvicorn", "hub.main:app", "--app-dir", $RepoRoot, "--host", $BindHost, "--port", $Port)
# No proxy stands in front of the hub, so a header may not claim another address (hub/security/guard.py),
# and no agent message comes near 1 MB (the default is 16 MB).
$UvicornArgs += @("--no-proxy-headers", "--ws-max-size", 1048576)
if ($Reload) { $UvicornArgs += @("--reload", "--reload-dir", (Join-Path $RepoRoot "hub")) }

Write-Host "Starting Nexus hub on http://${BindHost}:$Port  (health check: /health, API docs: /docs)"
& $VenvPython @UvicornArgs
exit $LASTEXITCODE
