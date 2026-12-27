<#
.SYNOPSIS
    Start the Nexus laptop agent from the repo's virtual environment.

.DESCRIPTION
    The agent reads AGENT_* settings from .env in the repo root. Make its token on the
    hub first:  .\.venv\Scripts\python.exe scripts\devices\pair_device.py <device-name>
    Stop it with Ctrl+C.

.EXAMPLE
    .\scripts\run_agent.ps1
#>

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$VenvPython = Join-Path $RepoRoot ".venv\Scripts\python.exe"

if (-not (Test-Path $VenvPython)) {
    Write-Error "No virtual environment at $RepoRoot\.venv. Create it first: python -m venv .venv; .\.venv\Scripts\python.exe -m pip install -r requirements.txt"
    exit 1
}

# "python -m agents.windows" finds the agents and hub packages in the current folder,
# so run it from the repo root and come back afterwards.
Push-Location $RepoRoot
try {
    & $VenvPython -m agents.windows
    $ExitCode = $LASTEXITCODE
}
finally {
    Pop-Location
}
exit $ExitCode
