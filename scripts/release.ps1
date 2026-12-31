# Builds the signed release app into the release folder, to try it on this PC. GitHub makes the real releases
# (.github/workflows/release.yml) with higher version codes, so a phone with one of those refuses this file.
$ErrorActionPreference = 'Stop'
if (-not $env:JAVA_HOME) { $env:JAVA_HOME = 'E:\dev\jdk-17' }
if (-not $env:ANDROID_HOME) { $env:ANDROID_HOME = 'E:\dev\android-sdk' }
if (-not (Test-Path 'E:\dev\keys\creator-camera.properties')) { throw 'There is no release key. Run scripts/release-key.ps1 once.' }
New-Item -ItemType Directory -Force 'E:\dev\tmp' | Out-Null
$env:TEMP = 'E:\dev\tmp'
$env:TMP = 'E:\dev\tmp'
$root = Split-Path $PSScriptRoot
Set-Location $root
$version = (Get-Content app.json -Raw | ConvertFrom-Json).expo.version

# Puts the version and the plugins of app.json into the android folder. Without --no-clean Expo deletes that folder first.
node node_modules/expo/bin/cli prebuild --platform android --no-clean --no-install
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Set-Location android
& .\gradlew.bat :app:assembleRelease '-PreactNativeArchitectures=arm64-v8a' --console=plain
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Set-Location $root
New-Item -ItemType Directory -Force release | Out-Null
Copy-Item android\app\build\outputs\apk\release\app-release.apk "release\CreatorCamera-$version.apk" -Force
& "$PSScriptRoot\sign-release.ps1" "release\CreatorCamera-$version.apk"
Write-Output "release\CreatorCamera-$version.apk"
