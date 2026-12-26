# Builds the debug app, installs it on the connected phone and starts Metro.
# Java cannot open its internal sockets in the default temp folder on this PC,
# so the build uses a temp folder on E: instead.
$ErrorActionPreference = 'Stop'
if (-not $env:JAVA_HOME) { $env:JAVA_HOME = 'E:\dev\jdk-17' }
if (-not $env:ANDROID_HOME) { $env:ANDROID_HOME = 'E:\dev\android-sdk' }
New-Item -ItemType Directory -Force 'E:\dev\tmp' | Out-Null
$env:TEMP = 'E:\dev\tmp'
$env:TMP = 'E:\dev\tmp'
$env:Path = "$env:ANDROID_HOME\platform-tools;$env:Path"
npx.cmd expo run:android
exit $LASTEXITCODE
