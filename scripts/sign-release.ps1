# Signs an app file with our private key: sign-release.ps1 <app.apk>
# Version 1.0.0 went out with the public debug key. The lineage file is the proof that the new key follows that one, so
# Android 9 and newer update 1.0.0 without losing its data, and from then on trust only the new key. Android 7 and 8
# cannot change a key, so there the old one stays.
# GitHub runs this too (.github/workflows/release.yml), on Linux and with its own key folder in CREATORCAM_KEYS.
param([Parameter(Mandatory)][string]$Apk)
$ErrorActionPreference = 'Stop'
if (-not $env:JAVA_HOME) { $env:JAVA_HOME = 'E:\dev\jdk-17' }
if (-not $env:ANDROID_HOME) { $env:ANDROID_HOME = 'E:\dev\android-sdk' }
$folder = if ($env:CREATORCAM_KEYS) { $env:CREATORCAM_KEYS } else { 'E:\dev\keys' }
$settings = Join-Path $folder 'creator-camera.properties'
if (-not (Test-Path $settings)) { throw 'There is no release key. Run scripts/release-key.ps1 once.' }
$key = Get-Content $settings -Raw | ConvertFrom-StringData
$lineage = Join-Path $folder 'creator-camera.lineage'
$oldStore = Join-Path $folder 'old-debug.keystore'
if (-not (Test-Path $oldStore)) { Copy-Item (Join-Path (Split-Path $PSScriptRoot) 'android/app/debug.keystore') $oldStore }
$tools = Get-ChildItem "$env:ANDROID_HOME/build-tools" -Directory | Sort-Object { [version]$_.Name } | Select-Object -Last 1
$java = "$env:JAVA_HOME/bin/java"
$signer = "$($tools.FullName)/lib/apksigner.jar"
# By way of the environment, so no password is in the list of running programs.
$env:CREATORCAM_PASS = $key.storePassword
$old = '--ks', $oldStore, '--ks-key-alias', 'androiddebugkey', '--ks-pass', 'pass:android'
$new = '--ks', $key.storeFile, '--ks-key-alias', $key.keyAlias, '--ks-pass', 'env:CREATORCAM_PASS'
try {
  if (-not (Test-Path $lineage)) {
    # The old key hands over the data and the own permissions of an installed app. It may not sign a later update.
    & $java -jar $signer rotate --out $lineage --old-signer @old --set-installed-data true --set-shared-uid false --set-permission true --set-rollback false --set-auth false --new-signer @new
    if ($LASTEXITCODE -ne 0) { throw 'The change of the key could not be written.' }
  }
  & $java -jar $signer sign --v4-signing-enabled false --lineage $lineage --rotation-min-sdk-version 28 @old --next-signer @new $Apk
  if ($LASTEXITCODE -ne 0) { throw 'The app could not be signed.' }
} finally {
  Remove-Item Env:CREATORCAM_PASS
}
