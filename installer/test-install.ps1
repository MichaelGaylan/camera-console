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
function Wait-Console($port) {
  for ($i = 0; $i -lt 120; $i++) {  # first start can be slow on a fresh machine
    try { return Invoke-RestMethod "http://localhost:$port/api/session" -TimeoutSec 2 } catch { Start-Sleep 1 }
  }
  # Out-Host: inside a function, plain output would become the return value and be lost.
  Get-ChildItem "$Dir\logs" -ErrorAction SilentlyContinue | ForEach-Object { Write-Host "--- $($_.Name)"; Get-Content $_.FullName -Tail 40 | Out-Host }
  Write-Host '--- service.xml'; Get-Content "$Dir\service\service.xml" -ErrorAction SilentlyContinue | Out-Host
  Write-Host '--- service'; Get-Service $brand.dir -ErrorAction SilentlyContinue | Format-List Name, Status, StartType | Out-Host
  Write-Host '--- listening'; netstat -ano | Select-String 'LISTENING' | Select-String ':87|:80' | Out-Host
  throw "FAILED: the console did not answer on port $port"
}

# 0. Pretend iSpy's web server holds 8080 and some other program holds 8765 (the first port setup tries).
$busy = foreach ($p in 8080, 8765) { $l = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Any, $p); $l.Start(); $l }

# 1. Pretend Gaylan already installed by hand: ZIP files plus a data folder with a camera.
New-Item -ItemType Directory -Force "$Dir\server", "$Dir\data" | Out-Null
Set-Content "$Dir\server\index.js" '// old by-hand copy'
Set-Content "$Dir\start-camera-console.bat" 'rem old'
Set-Content "$Dir\data\config.json" '{"port":8080,"retentionDays":7,"cams":[{"id":"cam-test1","name":"Driveway","active":false}]}'

# 2. Fresh install over it.
Run-Setup 'install-1.log'
$s = Wait-Console 8766
Check ($s.brand.VERSION -eq $brand.version) "console $($brand.version) answers on 8766 (8080 and 8765 were busy)"
Check ((Get-Content "$Dir\Open $($brand.name).url" -Raw) -match 'localhost:8766') 'Start menu shortcut points at port 8766'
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

# Reset console password (the Start menu shortcut runs this cmd as administrator).
$null = Invoke-RestMethod 'http://localhost:8766/api/setup' -Method Post -ContentType 'application/json' -Body '{"password":"secret123"}'
Check ((Wait-Console 8766).needsSetup -eq $false) 'password set'
& cmd.exe /c "`"$Dir\service\reset-password.cmd`" <nul"
Check ((Wait-Console 8766).needsSetup -eq $true) 'Reset console password asks for a new one'
Check ((Get-Content "$Dir\data\config.json" -Raw) -match 'Driveway') 'password reset keeps cameras'

# 8765 frees up, but an upgrade keeps the port chosen the first time.
$busy | Where-Object { $_.LocalEndpoint.Port -eq 8765 } | ForEach-Object { $_.Stop() }

# 3. Upgrade (install the same build again over itself).
Set-Content "$Dir\data\keep-me.txt" 'marker'
Run-Setup 'install-2.log'
$null = Wait-Console 8766
Check ((Get-Content "$Dir\service\service.xml" -Raw) -match '"8766"') 'upgrade keeps port 8766'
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
$busy | ForEach-Object { $_.Stop() }
Write-Host 'All install checks passed.'
exit 0
