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
    try { return Invoke-RestMethod "http://localhost:$port/api/session" -TimeoutSec 2 } catch { $lastErr = $_.Exception.Message; Start-Sleep 1 }
  }
  Write-Host "--- last error: $lastErr"
  Write-Host '--- one slow try (60 s)'; & curl.exe -s -S -i --max-time 60 "http://localhost:$port/api/session" | Out-Host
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
# Camera Finder: Start menu shortcut, and it starts, answers on this computer only and serves its page.
$finderLnk = "$env:ProgramData\Microsoft\Windows\Start Menu\Programs\$($brand.name)\Camera Finder.lnk"
Check (Test-Path $finderLnk) 'Start menu has Camera Finder'
$finder = Start-Process "$Dir\runtime\node.exe" -ArgumentList "`"$Dir\app\server\finder.js`"", '--console-port', '8766', '--no-open' -WorkingDirectory "$Dir\app" -PassThru -WindowStyle Hidden
for ($i = 0; $i -lt 30; $i++) { try { $fp = Invoke-RestMethod 'http://127.0.0.1:8770/api/ping' -TimeoutSec 2; break } catch { Start-Sleep 1 } }
Check ($fp.app -eq 'camera-finder') 'Camera Finder answers on 127.0.0.1:8770'
Check ((Invoke-WebRequest 'http://localhost:8770/' -UseBasicParsing).Content -match 'Camera Finder') 'Camera Finder page loads'
$ft = (Invoke-RestMethod 'http://localhost:8770/api/token').token
$fi = Invoke-RestMethod 'http://localhost:8770/api/info' -Headers @{ 'X-Finder' = $ft }
Check ($fi.consoleOk -eq $true) 'Camera Finder sees the console on 8766'
Stop-Process -Id $finder.Id -Force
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

# 3b. Update from inside the console (Install update): a local pretend release feed offers this
#     same setup file as a newer version. The console downloads it, checks its checksum and hands it
#     to the Task Scheduler, which upgrades the service while the console is stopped.
$feedDir = Join-Path $env:RUNNER_TEMP 'feed'
New-Item -ItemType Directory -Force $feedDir | Out-Null
$fakeVer = '99.0.0'
$fakeName = "$($brand.dir)-Setup-$fakeVer.exe"
Copy-Item $Exe (Join-Path $feedDir $fakeName)
$hash = (Get-FileHash (Join-Path $feedDir $fakeName) -Algorithm SHA256).Hash.ToLower()
@{ tag_name = "v$fakeVer"; body = 'Test release'; html_url = 'http://127.0.0.1:9123/';
   assets = @(@{ name = $fakeName; size = (Get-Item $Exe).Length; digest = "sha256:$hash"; browser_download_url = "http://127.0.0.1:9123/$fakeName" }) } |
  ConvertTo-Json -Depth 5 | Set-Content (Join-Path $feedDir 'latest.json') -Encoding utf8
$web = Start-Process python -ArgumentList '-m', 'http.server', '9123', '--bind', '127.0.0.1', '--directory', $feedDir -PassThru -WindowStyle Hidden
Start-Sleep 2
# Point the console at the pretend feed (test only; this setting isn't shown in the page).
& "$Dir\service\service.exe" stop | Out-Null
Start-Sleep 2
$cfg = Get-Content "$Dir\data\config.json" -Raw | ConvertFrom-Json
$cfg | Add-Member -NotePropertyName updates -NotePropertyValue ([pscustomobject]@{ check = $true; auto = $false; hour = 3; feed = 'http://127.0.0.1:9123/latest.json' }) -Force
$cfg | ConvertTo-Json -Depth 30 | Set-Content "$Dir\data\config.json" -Encoding utf8
& "$Dir\service\service.exe" start | Out-Null
$s = Wait-Console 8766
if ($s.needsSetup) { $null = Invoke-RestMethod 'http://localhost:8766/api/setup' -Method Post -ContentType 'application/json' -Body '{"password":"secret123"}' }
$null = Invoke-RestMethod 'http://localhost:8766/api/login' -Method Post -ContentType 'application/json' -Body '{"password":"secret123"}' -SessionVariable web1
$u = Invoke-RestMethod 'http://localhost:8766/api/update/check' -Method Post -WebSession $web1
Check ($u.available -eq $true -and $u.latest -eq $fakeVer) "console sees the update ($($u.error))"
Check ($u.canInstall -eq $true) 'console can install updates (installed as a service)'
$u = Invoke-RestMethod 'http://localhost:8766/api/update/install' -Method Post -WebSession $web1
Check ($u.phase -eq 'installing') 'download checked and handed to the Task Scheduler'
# Wait for setup to stop the console, upgrade, and start it again (the console then removes pending.json).
$pending = "$Dir\data\updates\pending.json"
for ($i = 0; $i -lt 240 -and (Test-Path $pending); $i++) { Start-Sleep 1 }
$null = Wait-Console 8766
$log = Get-Content "$Dir\data\updates\setup.log" -Raw -ErrorAction SilentlyContinue
if (-not $log -or $log -notmatch 'Installation process succeeded') { Write-Host '--- setup.log'; Write-Host $log }
Check ($log -match 'Installation process succeeded') 'setup ran from the console and succeeded'
Check (-not (Test-Path $pending)) 'console came back after the update'
Check ((Get-Content "$Dir\data\config.json" -Raw) -match 'Driveway') 'update keeps cameras'
Check (Test-Path "$Dir\data\keep-me.txt") 'update keeps the data folder'
Check ((Get-Content "$Dir\service\service.xml" -Raw) -match '"8766"') 'update keeps port 8766'
Check ((Get-Service $brand.dir).Status -eq 'Running') 'service running after the update'
# CAM-083: the password chosen before the update still signs in afterwards.
$login = $null
try { $login = Invoke-RestMethod 'http://localhost:8766/api/login' -Method Post -ContentType 'application/json' -Body '{"password":"secret123"}' } catch { Write-Host $_ }
Check ($login.ok -eq $true) 'same password signs in after the update'
for ($i = 0; $i -lt 30; $i++) { schtasks /Query /TN "$($brand.dir) update" 2>$null | Out-Null; if ($LASTEXITCODE -ne 0) { break }; Start-Sleep 1 }
Check ($LASTEXITCODE -ne 0) 'one-time update task removed'
$global:LASTEXITCODE = 0
Stop-Process -Id $web.Id -Force -ErrorAction SilentlyContinue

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
