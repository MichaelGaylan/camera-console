# End-to-end check of the setup program on a throwaway Windows machine (GitHub Actions):
# installs over a by-hand install, upgrades, and uninstalls, checking that settings survive each step.
# Don't run this on the camera computer: it installs and removes the app.
param([Parameter(Mandatory)] [string] $Exe)
$ErrorActionPreference = 'Stop'
$brand = node (Join-Path $PSScriptRoot 'brand-info.mjs') | ConvertFrom-Json
$Dir = "C:\$($brand.dir)"
$Logs = Join-Path (Split-Path -Parent $PSScriptRoot) 'build\out'

function Check($ok, $what) { if (-not $ok) { throw "FAILED: $what" } ; Write-Host "ok - $what" }
function Run-Setup($log) {
  $p = Start-Process $Exe -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/LOG=$Logs\$log" -Wait -PassThru
  Check ($p.ExitCode -eq 0) "setup exit code 0 ($log)"
}
function Wait-Console {
  for ($i = 0; $i -lt 60; $i++) {
    try { return Invoke-RestMethod 'http://localhost:8080/api/session' -TimeoutSec 2 } catch { Start-Sleep 1 }
  }
  Get-ChildItem "$Dir\logs" -ErrorAction SilentlyContinue | ForEach-Object { Write-Host "--- $($_.Name)"; Get-Content $_.FullName -Tail 40 }
  throw 'FAILED: the console did not answer on port 8080'
}

# 1. Pretend Gaylan already installed by hand: ZIP files plus a data folder with a camera.
New-Item -ItemType Directory -Force "$Dir\server", "$Dir\data" | Out-Null
Set-Content "$Dir\server\index.js" '// old by-hand copy'
Set-Content "$Dir\start-camera-console.bat" 'rem old'
Set-Content "$Dir\data\config.json" '{"port":8080,"retentionDays":7,"cams":[{"id":"cam-test1","name":"Driveway","active":false}]}'

# 2. Fresh install over it.
Run-Setup 'install-1.log'
$s = Wait-Console
Check ($s.brand.VERSION -eq $brand.version) "console $($brand.version) answers on port 8080"
Check ((Get-Service $brand.dir).Status -eq 'Running') 'Windows service is running'
Check ((Get-Service $brand.dir).StartType -eq 'Automatic') 'service starts with Windows'
Check ($null -ne (Get-NetFirewallRule -DisplayName $brand.name -ErrorAction SilentlyContinue)) 'firewall rule added'
Check ("$((Get-NetFirewallRule -DisplayName $brand.name).Profile)" -eq 'Private') 'firewall rule is for Private networks only'
Check (-not (Test-Path "$Dir\server")) 'old by-hand program files removed'
Check (-not (Test-Path "$Dir\start-camera-console.bat")) 'old .bat removed'
Check ((Get-Content "$Dir\data\config.json" -Raw) -match 'Driveway') 'existing settings and cameras kept'
& "$Dir\ffmpeg\ffmpeg.exe" -hide_banner -version | Select-Object -First 1
Check ($LASTEXITCODE -eq 0) 'bundled ffmpeg runs'
& "$Dir\ffmpeg\ffprobe.exe" -hide_banner -version | Select-Object -First 1
Check ($LASTEXITCODE -eq 0) 'bundled ffprobe runs'
Check ($s.needsSetup -eq $true) 'first sign-in asks to choose a password'

# 3. Upgrade (install the same build again over itself).
Set-Content "$Dir\data\keep-me.txt" 'marker'
Run-Setup 'install-2.log'
$null = Wait-Console
Check (Test-Path "$Dir\data\keep-me.txt") 'upgrade keeps the data folder'
Check ((Get-Content "$Dir\data\config.json" -Raw) -match 'Driveway') 'upgrade keeps cameras'
Check ((Get-Service $brand.dir).Status -eq 'Running') 'service running after upgrade'

# 4. Uninstall: program gone, data kept (the silent uninstall never deletes data).
$p = Start-Process "$Dir\unins000.exe" -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART' -Wait -PassThru
Check ($p.ExitCode -eq 0) 'uninstall exit code 0'
# The uninstaller hands over to a temporary copy of itself, so wait for it to finish.
for ($i = 0; $i -lt 60 -and (Test-Path "$Dir\unins000.exe"); $i++) { Start-Sleep 1 }
Start-Sleep 2
Check ($null -eq (Get-Service $brand.dir -ErrorAction SilentlyContinue)) 'service removed'
Check ($null -eq (Get-NetFirewallRule -DisplayName $brand.name -ErrorAction SilentlyContinue)) 'firewall rule removed'
Check (-not (Test-Path "$Dir\app")) 'program files removed'
Check (Test-Path "$Dir\data\keep-me.txt") 'uninstall keeps settings and recordings'
Write-Host 'All install checks passed.'
