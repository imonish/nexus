<#
.SYNOPSIS
    Build the Nexus app for other people: signed with your own key, and nothing private inside.

.DESCRIPTION
    First copy mobile\ to a short folder and run "expo prebuild" there (see mobile\README.md), then run this script
    from that copy. It needs your signing key: nexus-release.keystore and password.txt, by default in
    %USERPROFILE%\.nexus\android. Keep a second copy of both. Without them nobody can update the app later.

.EXAMPLE
    cd C:\nx\mobile; .\scripts\release-apk.ps1 -OutFile C:\nx\release\nexus-1.0.0.apk
#>
param(
    [Parameter(Mandatory)][string]$OutFile,
    [string]$KeyFolder = (Join-Path $env:USERPROFILE ".nexus\android")
)

$ErrorActionPreference = "Stop"
$Android = Join-Path (Split-Path -Parent $PSScriptRoot) "android"
$Key = Join-Path $KeyFolder "nexus-release.keystore"
$Password = Join-Path $KeyFolder "password.txt"
foreach ($file in $Android, $Key, $Password) {
    if (-not (Test-Path $file)) { throw "Not found: $file" }
}
if (-not $env:ANDROID_HOME) { $env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA "Android\Sdk" }
$Tools = (Get-ChildItem (Join-Path $env:ANDROID_HOME "build-tools") | Sort-Object { [version]$_.Name } | Select-Object -Last 1).FullName

# Old C++ results still hold the private paths, so they go first.
$Cache = Join-Path $Android "app\.cxx"
if (Test-Path $Cache) { Remove-Item $Cache -Recurse -Force }

Push-Location $Android
try {
    # Real phones only (no emulators). Without the last line, React Native writes this computer's address into the app.
    & .\gradlew.bat assembleRelease --init-script (Join-Path $PSScriptRoot "no-private-paths.gradle") `
        "-PreactNativeArchitectures=arm64-v8a,armeabi-v7a" `
        "-PreactNativeDevServerIp=localhost"
    if ($LASTEXITCODE -ne 0) { throw "The build failed" }
}
finally { Pop-Location }

New-Item -ItemType Directory -Force (Split-Path -Parent $OutFile) | Out-Null
$Built = Join-Path $Android "app\build\outputs\apk\release\app-release.apk"
& "$Tools\apksigner.bat" sign --ks $Key --ks-key-alias nexus --ks-pass "file:$Password" --v4-signing-enabled false --out $OutFile $Built
if ($LASTEXITCODE -ne 0) { throw "Signing failed" }
& "$Tools\apksigner.bat" verify --print-certs $OutFile
Write-Host "`nReady: $OutFile"
Write-Host "SHA-256: $((Get-FileHash $OutFile -Algorithm SHA256).Hash.ToLower())"
