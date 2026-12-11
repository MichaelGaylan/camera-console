# Builds the Windows setup program: build\out\<App>-Setup-<version>.exe
# Runs on Windows (GitHub Actions does this on every push). Needs Node.js 20+ and internet.
# Every download is checked against its published SHA-256 before use.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # makes Invoke-WebRequest much faster

$Root  = Split-Path -Parent $PSScriptRoot
$Build = Join-Path $Root 'build'
$Stage = Join-Path $Build 'stage'
$Cache = Join-Path $Build 'cache'
$Out   = Join-Path $Build 'out'
if (Test-Path $Stage) { Remove-Item $Stage -Recurse -Force }
New-Item -ItemType Directory -Force $Stage, $Cache, $Out | Out-Null

$brand = node (Join-Path $PSScriptRoot 'brand-info.mjs') | ConvertFrom-Json
Write-Host "Building $($brand.name) $($brand.version) (build $($brand.build))"

function Get-Checked($Url, $Sha256, $Name) {
  $file = Join-Path $Cache $Name
  if (-not (Test-Path $file) -or (Get-FileHash $file -Algorithm SHA256).Hash -ne $Sha256.ToUpper()) {
    Write-Host "Downloading $Url"
    Invoke-WebRequest $Url -OutFile $file
  }
  $got = (Get-FileHash $file -Algorithm SHA256).Hash
  if ($got -ne $Sha256.ToUpper()) { throw "Checksum mismatch for $Name (expected $Sha256, got $got)" }
  return $file
}
function Expand-Fresh($Zip, $Name) {
  $dest = Join-Path $Cache $Name
  if (Test-Path $dest) { Remove-Item $dest -Recurse -Force }
  Expand-Archive $Zip -DestinationPath $dest
  return (Get-ChildItem $dest -Directory | Select-Object -First 1).FullName
}

# ---- Node.js: newest LTS, official build ----
$nodeVer = ((Invoke-RestMethod 'https://nodejs.org/dist/index.json') | Where-Object { $_.lts } | Select-Object -First 1).version
$nodeZip = "node-$nodeVer-win-x64.zip"
$sums = (Invoke-WebRequest "https://nodejs.org/dist/$nodeVer/SHASUMS256.txt").Content -split "`n"
$nodeSha = (($sums | Where-Object { $_ -match "\s$([regex]::Escape($nodeZip))$" }) -split '\s+')[0]
$nodeDir = Expand-Fresh (Get-Checked "https://nodejs.org/dist/$nodeVer/$nodeZip" $nodeSha $nodeZip) 'node'
New-Item -ItemType Directory -Force "$Stage\runtime" | Out-Null
Copy-Item "$nodeDir\node.exe", "$nodeDir\LICENSE" "$Stage\runtime\"
Write-Host "Node.js $nodeVer"

# ---- ffmpeg: BtbN's LGPL Windows build of the newest release branch ----
$ffBase = 'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest'
# Saved to a file first: GitHub serves it as binary, so .Content would be bytes, not text.
$ffSums = Join-Path $Cache 'ffmpeg-checksums.sha256'
Invoke-WebRequest "$ffBase/checksums.sha256" -OutFile $ffSums
$ffLines = Get-Content $ffSums |
  Where-Object { $_ -match '^([0-9a-f]{64})\s+(ffmpeg-n([\d.]+)-latest-win64-lgpl-[\d.]+\.zip)\s*$' } |
  ForEach-Object { [pscustomobject]@{ Sha = $Matches[1]; Zip = $Matches[2]; Ver = [version]$Matches[3] } }
$ff = $ffLines | Sort-Object Ver -Descending | Select-Object -First 1
if (-not $ff) { throw 'Could not find an ffmpeg build in the checksum list' }
$ffDir = Expand-Fresh (Get-Checked "$ffBase/$($ff.Zip)" $ff.Sha $ff.Zip) 'ffmpeg'
New-Item -ItemType Directory -Force "$Stage\ffmpeg" | Out-Null
Copy-Item "$ffDir\bin\ffmpeg.exe", "$ffDir\bin\ffprobe.exe", "$ffDir\LICENSE.txt" "$Stage\ffmpeg\"
@"
ffmpeg $($ff.Ver) ($($ff.Zip)), LGPL v2.1 or later. See LICENSE.txt.
Source code: https://github.com/FFmpeg/FFmpeg (tag n$($ff.Ver))
Build scripts: https://github.com/BtbN/FFmpeg-Builds
"@ | Set-Content "$Stage\ffmpeg\SOURCE.txt"
Write-Host "ffmpeg $($ff.Zip)"

# ---- WinSW 2.12.0 (MIT): runs the console as a Windows service. Pinned. ----
New-Item -ItemType Directory -Force "$Stage\service" | Out-Null
Copy-Item (Get-Checked 'https://github.com/winsw/winsw/releases/download/v2.12.0/WinSW.NET461.exe' `
  'b5066b7bbdfba1293e5d15cda3caaea88fbeab35bd5b38c41c913d492aadfc4f' 'WinSW.NET461.exe') "$Stage\service\service.exe"
$xml = (Get-Content "$PSScriptRoot\service.xml" -Raw).Replace('{{ID}}', $brand.dir).Replace('{{NAME}}', [Security.SecurityElement]::Escape($brand.name))
Set-Content "$Stage\service\service.xml" $xml -Encoding UTF8
Copy-Item "$PSScriptRoot\reset-password.cmd" "$Stage\service\"

# ---- The app itself, with only the packages it needs to run ----
New-Item -ItemType Directory -Force "$Stage\app" | Out-Null
Copy-Item "$Root\server", "$Root\public" "$Stage\app\" -Recurse
Copy-Item "$Root\package.json", "$Root\package-lock.json" "$Stage\app\"
Push-Location "$Stage\app"
try { npm ci --omit=dev --no-audit --no-fund; if ($LASTEXITCODE) { throw 'npm ci failed' } } finally { Pop-Location }
# The AI runtime ships for every system (about 600 MB); keep only 64-bit Windows (about 60 MB).
Get-ChildItem "$Stage\app\node_modules\onnxruntime-node\bin\*\*" -Directory | Where-Object { $_.Name -ne 'win32' } | Remove-Item -Recurse -Force
Get-ChildItem "$Stage\app\node_modules\onnxruntime-node\bin\*\win32\*" -Directory | Where-Object { $_.Name -ne 'x64' } | Remove-Item -Recurse -Force
Copy-Item "$Root\docs\USER-GUIDE.pdf" "$Stage\USER-GUIDE.pdf"

# ---- Compile the setup program with Inno Setup 6 ----
$iscc = @("${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe", "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe") |
  Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) {
  Write-Host 'Installing Inno Setup'
  choco install innosetup -y --no-progress | Out-Host
  $iscc = @("${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
  if (-not $iscc) { throw 'Inno Setup 6 not found' }
}
$outName = "$($brand.dir)-Setup-$($brand.version)"
& $iscc /Qp "/DAppName=$($brand.name)" "/DAppDirName=$($brand.dir)" "/DAppVersion=$($brand.version)" `
  "/DAppPublisher=$($brand.publisher)" "/DStageDir=$Stage" "/DOutputDir=$Out" "/DOutputName=$outName" "$PSScriptRoot\setup.iss"
if ($LASTEXITCODE) { throw "Inno Setup failed ($LASTEXITCODE)" }

$exe = Join-Path $Out "$outName.exe"
Write-Host "Built $exe ($([math]::Round((Get-Item $exe).Length / 1MB, 1)) MB)"
if ($env:GITHUB_OUTPUT) {
  "exe=$exe" | Add-Content $env:GITHUB_OUTPUT
  "name=$($brand.name)" | Add-Content $env:GITHUB_OUTPUT
  "dir=$($brand.dir)" | Add-Content $env:GITHUB_OUTPUT
  "version=$($brand.version)" | Add-Content $env:GITHUB_OUTPUT
  "build=$($brand.build)" | Add-Content $env:GITHUB_OUTPUT
}
