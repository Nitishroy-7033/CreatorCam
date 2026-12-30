# Makes the private key that signs every release. Run it once, then keep a copy of the folder in a safe place.
# If the key or its password is lost, installed apps can never be updated again.
$ErrorActionPreference = 'Stop'
$folder = 'E:\dev\keys'
$store = Join-Path $folder 'creator-camera.jks'
$settings = Join-Path $folder 'creator-camera.properties'
if ((Test-Path $store) -or (Test-Path $settings)) { throw "There is already a key in $folder. It is never replaced." }
if (-not $env:JAVA_HOME) { $env:JAVA_HOME = 'E:\dev\jdk-17' }
New-Item -ItemType Directory -Force $folder | Out-Null

$bytes = New-Object byte[] 24
$random = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$random.GetBytes($bytes)
$random.Dispose()
$env:CREATORCAM_PASS = -join ($bytes | ForEach-Object { $_.ToString('x2') })
try {
  # keytool writes its progress to the error stream, which is not an error.
  $ErrorActionPreference = 'Continue'
  & "$env:JAVA_HOME\bin\keytool.exe" -genkeypair -keystore $store -storetype PKCS12 -alias creatorcamera -keyalg RSA -keysize 4096 -sigalg SHA256withRSA -validity 18250 -dname 'CN=Creator Camera' '-storepass:env' CREATORCAM_PASS '-keypass:env' CREATORCAM_PASS
  if ($LASTEXITCODE -ne 0) { throw 'keytool could not make the key.' }
  $ErrorActionPreference = 'Stop'
  $lines = "storeFile=E:/dev/keys/creator-camera.jks", "storePassword=$env:CREATORCAM_PASS", 'keyAlias=creatorcamera', "keyPassword=$env:CREATORCAM_PASS"
  [System.IO.File]::WriteAllLines($settings, [string[]]$lines)
} finally {
  Remove-Item Env:CREATORCAM_PASS
}
# Only this Windows user can open the folder.
$me = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
& "$env:SystemRoot\System32\icacls.exe" $folder /inheritance:r /grant:r "*${me}:(OI)(CI)F" | Out-Null
if ($LASTEXITCODE -ne 0) { throw "The key is made, but $folder is still open to other users of this PC." }
Write-Output "The key is in $folder. Copy that folder to a safe place now."
