# Auto-Setup & Startup Kesiswaan-SMADA v4.0 (Windows + Auto-Fallback)
# Penggunaan:
#   powershell -ExecutionPolicy Bypass -File .\setup-windows.ps1
#   powershell -ExecutionPolicy Bypass -File .\setup-windows.ps1 -NoStart
param(
  [switch]$NoStart
)

$ErrorActionPreference = 'Stop'
$env:NODE_OPTIONS = "--max-old-space-size=2048"

Write-Host "===========================================================" -ForegroundColor Cyan
Write-Host "  AUTO-SETUP KESISWAAN-SMADA v4.0 (WINDOWS / AUTO-HEAL)    " -ForegroundColor Cyan
Write-Host "===========================================================" -ForegroundColor Cyan

function Update-EnvPath {
  $mPath = [Environment]::GetEnvironmentVariable("Path", "Machine")
  $uPath = [Environment]::GetEnvironmentVariable("Path", "User")
  $env:Path = "$mPath;$uPath"
  if (Test-Path "$env:ProgramFiles\nodejs\node.exe") { $env:Path = "$env:ProgramFiles\nodejs;$env:Path" }
  if (Test-Path "$env:LOCALAPPDATA\Programs\nodejs\node.exe") { $env:Path = "$env:LOCALAPPDATA\Programs\nodejs;$env:Path" }
  if (Test-Path "$env:ProgramFiles\Git\cmd\git.exe") { $env:Path = "$env:ProgramFiles\Git\cmd;$env:Path" }
  if (Test-Path "$env:ProgramFiles\7-Zip\7z.exe") { $env:Path = "$env:ProgramFiles\7-Zip;$env:Path" }
}
Update-EnvPath

# 1. CEK & INSTALL DEPENDENSI (winget + Fallback Download Langsung)
function Install-NodeDirect {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  Write-Host "[*] Mengambil versi terbaru Node.js LTS dari nodejs.org..." -ForegroundColor Cyan
  $releases = Invoke-RestMethod -Uri "https://nodejs.org/dist/index.json"
  $lts = $releases | Where-Object { $_.lts -ne $false } | Select-Object -First 1
  $ver = $lts.version
  $arch = if ([Environment]::Is64BitOperatingSystem) { "x64" } else { "x86" }
  $url = "https://nodejs.org/dist/$ver/node-$ver-$arch.msi"
  $msi = "$env:TEMP\node-$ver-$arch.msi"

  Write-Host "[*] Mengunduh Node.js $ver ($arch)..." -ForegroundColor Cyan
  $oldPref = $ProgressPreference
  $ProgressPreference = 'SilentlyContinue'
  Invoke-WebRequest -Uri $url -OutFile $msi
  $ProgressPreference = $oldPref

  Write-Host "[*] Menginstal Node.js $ver..." -ForegroundColor Cyan
  Start-Process msiexec.exe -ArgumentList "/i `"$msi`" /qb" -Wait
  Remove-Item $msi -Force -ErrorAction SilentlyContinue
  Update-EnvPath
  Write-Host "[OK] Node.js $ver berhasil terpasang!" -ForegroundColor Green
}

function Test-Dependency($Cmd, $WingetId, $Label, $FallbackUrl) {
  if (Get-Command $Cmd -ErrorAction SilentlyContinue) {
    Write-Host "[OK] $Label sudah terpasang." -ForegroundColor Green
    return
  }
  if ($NoStart) {
    Write-Warning "$Label ($Cmd) belum terpasang."
    return
  }

  $ans = Read-Host "[!] $Label ($Cmd) belum terpasang. Install sekarang? (Y/n)"
  if ($ans -in @("n","N")) { return }

  $wingetCmd = Get-Command winget -ErrorAction SilentlyContinue
  if (-not $wingetCmd -and (Test-Path "$env:LOCALAPPDATA\Microsoft\WindowsApps\winget.exe")) {
    $wingetCmd = "$env:LOCALAPPDATA\Microsoft\WindowsApps\winget.exe"
  }

  if ($wingetCmd) {
    try {
      & $wingetCmd install --id $WingetId -e --source winget --accept-package-agreements --accept-source-agreements
      Update-EnvPath
    } catch {
      Write-Warning "winget gagal untuk $Label. Mencoba jalur fallback..."
      if ($Cmd -eq "node") { Install-NodeDirect }
      elseif ($FallbackUrl) { Start-Process $FallbackUrl }
    }
  } elseif ($Cmd -eq "node") {
    Write-Host "[i] winget tidak tersedia. Beralih ke download installer resmi..." -ForegroundColor Yellow
    Install-NodeDirect
  } else {
    Write-Host "[i] winget tidak tersedia. Membuka halaman download $Label di browser..." -ForegroundColor Yellow
    if ($FallbackUrl) { Start-Process $FallbackUrl }
  }
}

Write-Host "`n--- [1/4] Cek Dependensi ---" -ForegroundColor Yellow
Test-Dependency "node" "OpenJS.NodeJS.LTS" "Node.js LTS" "https://nodejs.org/"
Test-Dependency "git" "Git.Git" "Git for Windows" "https://git-scm.com/download/win"
Test-Dependency "7z" "7zip.7zip" "7-Zip (untuk .rar/.7z)" "https://www.7-zip.org/"

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Error "Node.js belum terpasang atau belum masuk PATH. Tutup & buka ulang terminal jika baru saja install."
  exit 1
}

$nodeVer = (node --version).Trim()
$major = [int]($nodeVer.TrimStart('v').Split('.')[0])
Write-Host "[i] Node.js: $nodeVer | npm: $(npm.cmd --version)"
if ($major -lt 22) {
  Write-Error "Versi Node.js minimal adalah v22.5+ (untuk built-in node:sqlite tanpa kompilasi native; terdeteksi $nodeVer)."
  exit 1
}

# 2. CARI FOLDER PROJECT ATAU ARSIP
Write-Host "`n--- [2/4] Mencari Direktori / Arsip Project ---" -ForegroundColor Yellow

function Test-ValidProject($Path) {
  return (Test-Path "$Path\package.json") -and (Test-Path "$Path\api") -and ((Test-Path "$Path\server.ts") -or (Test-Path "$Path\server.js"))
}

$ProjectDir = ""
$SearchDirs = @(
  $PWD.Path,
  "$env:USERPROFILE\kesiswaan-smada",
  "$env:USERPROFILE\absensi-smada",
  "C:\kesiswaan-smada",
  "$env:USERPROFILE\Desktop\kesiswaan-smada",
  "$env:USERPROFILE\Downloads\kesiswaan-smada"
)

foreach ($d in $SearchDirs) {
  if (Test-ValidProject $d) {
    $ProjectDir = $d
    Write-Host "[OK] Folder project ditemukan: $ProjectDir" -ForegroundColor Green
    break
  }
}

if (-not $ProjectDir -and -not $NoStart) {
  Write-Host "[i] Folder project belum ditemukan. Mencari file arsip (.zip/.rar/.7z/.tar.gz)..."
  $ArchivePaths = @($PWD.Path, "$env:USERPROFILE\Downloads", "$env:USERPROFILE\Desktop")
  $Archive = $null
  foreach ($p in $ArchivePaths) {
    if (Test-Path $p) {
      $Archive = Get-ChildItem -Path $p -File -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -match "(kesiswaan|absensi).*\.(zip|rar|7z|tar\.gz)$" } |
        Select-Object -First 1
      if ($Archive) { break }
    }
  }

  if ($Archive) {
    Write-Host "[+] Arsip ditemukan: $($Archive.FullName)" -ForegroundColor Cyan
    $doExt = Read-Host "Ekstrak arsip ini sekarang? (Y/n)"
    if ($doExt -notin @("n","N")) {
      Write-Host "Pilih lokasi ekstrak:"
      Write-Host "  1) Internal User ($env:USERPROFILE\kesiswaan-smada)"
      Write-Host "  2) Di folder yang sama ($($Archive.DirectoryName)\kesiswaan-smada)"
      Write-Host "  3) Custom folder"
      $opt = Read-Host "Pilihan [1/2/3]"

      switch ($opt) {
        "1" { $DestDir = "$env:USERPROFILE\kesiswaan-smada" }
        "2" { $DestDir = "$($Archive.DirectoryName)\kesiswaan-smada" }
        "3" { $DestDir = Read-Host "Masukkan path folder tujuan (contoh: D:\Project\smada)" }
        default { $DestDir = "$env:USERPROFILE\kesiswaan-smada" }
      }

      New-Item -ItemType Directory -Force -Path $DestDir | Out-Null
      if ($Archive.Extension -eq ".zip") {
        Expand-Archive -Path $Archive.FullName -DestinationPath $DestDir -Force
      } elseif (Get-Command "7z" -ErrorAction SilentlyContinue) {
        & 7z x $Archive.FullName "-o$DestDir" -y | Out-Null
      } else {
        Write-Host "[!] Butuh 7-Zip untuk ekstrak $($Archive.Extension)." -ForegroundColor Red
        exit 1
      }

      if (Test-ValidProject $DestDir) {
        $ProjectDir = $DestDir
      } else {
        $sub = Get-ChildItem -Path $DestDir -Recurse -Include "server.ts","server.js" -Depth 2 | Select-Object -First 1
        $ProjectDir = if ($sub) { $sub.DirectoryName } else { $DestDir }
      }
      Write-Host "[OK] Berhasil diekstrak ke: $ProjectDir" -ForegroundColor Green
    }
  }
}

while (-not $ProjectDir -or -not (Test-Path $ProjectDir)) {
  if ($NoStart) { Write-Error "Folder project tidak ditemukan."; exit 1 }
  $ProjectDir = Read-Host "Masukkan path folder project secara manual"
}

Set-Location $ProjectDir
Write-Host "[i] Direktori aktif: $ProjectDir" -ForegroundColor Cyan

# === FUNGSI AUTO-RECOVERY (NPM INSTALL & BUILD) ===
function Invoke-SafeNpmInstall($TargetDir = ".") {
  $argsBase = if ($TargetDir -eq ".") { @("install") } else { @("--prefix", $TargetDir, "install") }
  Write-Host "[*] Menjalankan npm install ($TargetDir)..." -ForegroundColor Cyan
  & npm.cmd @argsBase
  if ($LASTEXITCODE -eq 0) { return $true }

  Write-Warning "npm install gagal. Fallback 1: mencoba --legacy-peer-deps..."
  & npm.cmd @argsBase --legacy-peer-deps
  if ($LASTEXITCODE -eq 0) { return $true }

  Write-Warning "Masih gagal. Fallback 2: bersihkan cache npm & ulangi..."
  & npm.cmd cache clean --force | Out-Null
  & npm.cmd @argsBase --legacy-peer-deps --no-audit
  return ($LASTEXITCODE -eq 0)
}

function Invoke-SafeBuild {
  Write-Host "[*] Menjalankan npm run build..." -ForegroundColor Cyan
  $null = & npm.cmd run build 2>&1 | Tee-Object -Variable buildLog
  $buildLog | ForEach-Object { Write-Host $_ }
  if ($LASTEXITCODE -eq 0) { return $true }

  $logText = ($buildLog | Out-String)
  Write-Warning "Build gagal. Menganalisis error untuk auto-fallback..."

  # Kasus 1: Kendala binary esbuild
  if ($logText -match "esbuild|does not match binary version|The service was stopped") {
    Write-Host "[*] Fallback esbuild: menjalankan rebuild esbuild di frontend..." -ForegroundColor Yellow
    Remove-Item Env:\ESBUILD_BINARY_PATH -ErrorAction SilentlyContinue
    & npm.cmd --prefix frontend rebuild esbuild
    & npm.cmd run build
    if ($LASTEXITCODE -eq 0) {
      Write-Host "[OK] Build berhasil setelah auto-fallback esbuild!" -ForegroundColor Green
      return $true
    }
  }

  # Kasus 2: Kehabisan memori (OOM)
  if ($logText -match "heap out of memory|JavaScript heap|Allocation failed") {
    Write-Host "[*] Fallback OOM: menaikkan batas RAM ke 4096MB & ulangi build..." -ForegroundColor Yellow
    $env:NODE_OPTIONS = "--max-old-space-size=4096"
    & npm.cmd run build
    if ($LASTEXITCODE -eq 0) {
      Write-Host "[OK] Build berhasil setelah menaikkan memori!" -ForegroundColor Green
      return $true
    }
  }

  # Kasus 3: Modul hilang / belum terinstall
  if ($logText -match "Cannot find module|is not recognized|vite|tsc") {
    Write-Host "[*] Fallback modul hilang: menginstal ulang dependensi..." -ForegroundColor Yellow
    Invoke-SafeNpmInstall "." | Out-Null
    if (Test-Path "frontend\package.json") { Invoke-SafeNpmInstall "frontend" | Out-Null }
    & npm.cmd run build
    if ($LASTEXITCODE -eq 0) {
      Write-Host "[OK] Build berhasil setelah reinstall modul!" -ForegroundColor Green
      return $true
    }
  }

  Write-Host "[!] Build tetap gagal setelah semua fallback. Periksa pesan error di atas." -ForegroundColor Red
  return $false
}

# 3. DEPENDENSI PROJECT, .env.local, SQLITE DATA DIR, MIGRASI & BUILD
Write-Host "`n--- [3/4] Dependensi Project, .env, Database SQLite & Build ---" -ForegroundColor Yellow

if (-not (Test-Path "data")) {
  New-Item -ItemType Directory -Force -Path "data" | Out-Null
}

if (-not (Test-Path ".env.local") -and -not (Test-Path ".env")) {
  $envSrc = if (Test-Path ".env.example") { ".env.example" } elseif (Test-Path ".env.example.example") { ".env.example.example" } else { "" }
  if ($envSrc) {
    Copy-Item $envSrc ".env.local"
    Write-Warning ".env.local dibuat dari $envSrc (default DB_DRIVER=sqlite lokal, REDIS_ENABLED=false). Ganti ADMIN_PASS & DEVICE_KEY."
    if (-not $NoStart) {
      $doEnv = Read-Host "Buka .env.local di Notepad sekarang? (y/N)"
      if ($doEnv -in @("y","Y")) { Start-Process notepad.exe ".env.local" -Wait }
    }
  }
}

if ($NoStart) {
  Invoke-SafeNpmInstall "." | Out-Null
  if (Test-Path "frontend\package.json") { Invoke-SafeNpmInstall "frontend" | Out-Null }
  Write-Host "[*] Menjalankan migrasi database (npm.cmd run db:migrate)..." -ForegroundColor Cyan
  & npm.cmd run db:migrate
  if ($LASTEXITCODE -ne 0) { Write-Warning "Migrasi database gagal - periksa DB_DRIVER/DATABASE_URL di .env.local." }
  if (-not (Invoke-SafeBuild)) { exit 1 }
  Write-Host "[OK] Setup, migrasi & build selesai. Jalankan server dengan: npm.cmd start" -ForegroundColor Green
  exit 0
}

if (-not (Test-Path "node_modules")) {
  $doNpm = Read-Host "[!] node_modules (root) belum ada. Install sekarang? (Y/n)"
  if ($doNpm -notin @("n","N")) { Invoke-SafeNpmInstall "." | Out-Null }
} else {
  Write-Host "[OK] node_modules (root) sudah siap." -ForegroundColor Green
}

if (Test-Path "frontend\package.json") {
  if (-not (Test-Path "frontend\node_modules")) {
    $doFeNpm = Read-Host "[!] frontend\node_modules belum ada. Install sekarang? (Y/n)"
    if ($doFeNpm -notin @("n","N")) { Invoke-SafeNpmInstall "frontend" | Out-Null }
  } else {
    Write-Host "[OK] frontend\node_modules sudah siap." -ForegroundColor Green
  }
}

$needBuild = (-not (Test-Path "dist\server.js")) -or ((Test-Path "frontend\package.json") -and (-not (Test-Path "dist\client\index.html")))
if ($needBuild) {
  $doBuild = Read-Host "[!] Build produksi belum lengkap. Jalankan auto-build sekarang? (Y/n)"
  if ($doBuild -notin @("n","N")) { Invoke-SafeBuild | Out-Null }
} else {
  Write-Host "[OK] Build produksi (dist\server.js & dist\client) sudah siap." -ForegroundColor Green
}

# 4. FUNGSI GITHUB AUTO-UPLOADER INTERAKTIF
function Initialize-GitUploader {
  Write-Host "`n=== Setup GitHub Auto-Uploader ===" -ForegroundColor Cyan
  $gName   = Read-Host "Git Username (contoh: d1nnastyxx)"
  $gEmail  = Read-Host "Git Email"
  $gRepo   = Read-Host "URL Repo GitHub (https://github.com/user/repo.git)"
  $gBranch = Read-Host "Branch default [main]"
  $gMsg    = Read-Host "Pesan commit default [Update project]"

  if (-not $gBranch) { $gBranch = "main" }
  if (-not $gMsg)    { $gMsg = "Update project" }

  if ($gName)  { git config --global user.name "$gName" }
  if ($gEmail) { git config --global user.email "$gEmail" }

  @{ repo = $gRepo; branch = $gBranch; msg = $gMsg } | ConvertTo-Json | Set-Content ".gup.json" -Encoding UTF8
  Write-Host "[OK] Konfigurasi GitHub tersimpan di .gup.json" -ForegroundColor Green
}

function Invoke-GitUpload {
  if (-not (Test-Path ".gup.json")) {
    Write-Host "[!] Jalankan Setup GitHub dulu (Menu 8)." -ForegroundColor Yellow
    return
  }
  $cfg = Get-Content ".gup.json" | ConvertFrom-Json
  if (-not (Test-Path ".gitignore")) {
    @(
      "node_modules/"
      "frontend/node_modules/"
      "dist/"
      ".cache/"
      "coverage/"
      "tmp/"
      "data/"
      "*.db"
      "*.db-wal"
      "*.db-shm"
      "*.sqlite"
      "*.sqlite3"
      "*.sqlite-wal"
      "*.sqlite-shm"
      ".env"
      ".env.local"
      ".env.*.local"
      ".vercel/"
      ".netlify/"
      ".gup.conf"
      ".gup.json"
      "*.zip"
      "*.rar"
      "*.7z"
      "*.tar.gz"
      "*.tgz"
      ".DS_Store"
      "Thumbs.db"
      "*.log"
    ) -join "`n" | Set-Content ".gitignore"
  }

  $hasOrigin = $false
  try {
    git remote get-url origin | Out-Null
    $hasOrigin = $true
  } catch {
    $hasOrigin = $false
  }

  if (-not (Test-Path ".git") -or -not $hasOrigin) {
    if (-not (Test-Path ".git")) { git init }
    git branch -M $cfg.branch
    if ($hasOrigin) { git remote remove origin }
    git remote add origin $cfg.repo
    git add -A
    git commit -m "Initial commit"
    git push -u origin $cfg.branch
  } else {
    $msg = Read-Host "Pesan commit [Enter = $($cfg.msg)]"
    if (-not $msg) { $msg = $cfg.msg }
    git add -A
    git commit -m "$msg"
    git push origin $cfg.branch
    if ($LASTEXITCODE -ne 0) {
      Write-Warning "Push ditolak. Mencoba git pull --rebase lalu push ulang..."
      git pull --rebase origin $cfg.branch
      if ($LASTEXITCODE -eq 0) { git push origin $cfg.branch }
    }
  }
  Write-Host "[OK] Upload ke GitHub selesai!" -ForegroundColor Green
}

# 5. FUNGSI ARSIP PROJECT BERSIH (.zip via .NET System.IO.Compression.ZipFile)
function Test-DirectoryWritable {
  param(
    [Parameter(Mandatory = $true)]
    [string]$DirectoryPath
  )
  if (-not (Test-Path -LiteralPath $DirectoryPath -PathType Container)) {
    return $false
  }
  $probeName = ".smada_write_test_" + [Guid]::NewGuid().ToString("N")
  $probePath = Join-Path -Path $DirectoryPath -ChildPath $probeName
  try {
    [System.IO.File]::WriteAllText($probePath, "ok")
    [System.IO.File]::Delete($probePath)
    return $true
  } catch {
    if (Test-Path -LiteralPath $probePath) {
      Remove-Item -LiteralPath $probePath -Force -ErrorAction SilentlyContinue
    }
    return $false
  }
}

function Export-ProjectArchive {
  param(
    [string]$SourceDir = $ProjectDir,
    [string]$DestinationDir = "",
    [switch]$PassThru
  )

  if (-not $SourceDir -or -not (Test-Path -LiteralPath $SourceDir -PathType Container)) {
    Write-Host "[!] Direktori sumber project tidak valid: $SourceDir" -ForegroundColor Red
    return
  }

  Add-Type -AssemblyName System.IO.Compression
  Add-Type -AssemblyName System.IO.Compression.FileSystem

  $srcFull = (Resolve-Path -LiteralPath $SourceDir).Path.TrimEnd('\', '/')
  $projName = Split-Path -Path $srcFull -Leaf
  if (-not $projName) { $projName = "kesiswaan-smada" }

  # Ambil versi dinamis dari package.json (fallback 4.0)
  $appVer = "4.0"
  $pkgPath = Join-Path -Path $srcFull -ChildPath "package.json"
  if (Test-Path -LiteralPath $pkgPath) {
    try {
      $pkgObj = Get-Content -LiteralPath $pkgPath -Raw | ConvertFrom-Json
      if ($pkgObj.version) {
        $parsedVer = ([string]$pkgObj.version).Trim()
        if ($parsedVer) {
          $appVer = ($parsedVer -replace '\.0$', '')
        }
      }
    } catch {
      $appVer = "4.0"
    }
  }

  $timestamp = Get-Date -Format "yyyyMMdd-HHmm"
  $zipFileName = "kesiswaan-smada-v$appVer-$timestamp.zip"
  $rootDrive = [System.IO.Path]::GetPathRoot($srcFull)
  $targetDir = ""
  $usedRootOption = $false

  if ($DestinationDir) {
    $customClean = $DestinationDir.Trim().Trim('"').Trim("'")
    if (-not $customClean) {
      Write-Host "[!] Path folder tujuan tidak boleh kosong." -ForegroundColor Red
      return
    }
    if (-not (Test-Path -LiteralPath $customClean)) {
      try {
        $null = New-Item -ItemType Directory -Force -Path $customClean
      } catch {
        Write-Host "[!] Gagal membuat folder tujuan ($customClean): $($_.Exception.Message)" -ForegroundColor Red
        return
      }
    }
    if (-not (Test-DirectoryWritable -DirectoryPath $customClean)) {
      Write-Host "[!] Folder tujuan tidak dapat ditulisi: $customClean" -ForegroundColor Red
      return
    }
    $targetDir = (Resolve-Path -LiteralPath $customClean).Path
  } else {
    Write-Host "`n=== Arsipkan Project Bersih (.zip) ===" -ForegroundColor Cyan
    Write-Host "Nama arsip : $zipFileName"
    Write-Host "Root folder: $projName/"
    Write-Host ""
    Write-Host "Pilih lokasi simpan arsip:"
    Write-Host "  1) Root ($rootDrive | fallback otomatis ke $env:USERPROFILE jika non-Admin)"
    Write-Host "  2) Folder yang sama ($srcFull)"
    Write-Host "  3) Custom folder (masukkan path manual)"
    Write-Host "  0) Batal"
    $locOpt = Read-Host "Pilihan [1/2/3/0]"

    switch ($locOpt) {
      "1" {
        $usedRootOption = $true
        if (Test-DirectoryWritable -DirectoryPath $rootDrive) {
          $targetDir = $rootDrive
        } else {
          Write-Host "[!] Tidak memiliki izin tulis di $rootDrive (non-Administrator). Fallback otomatis ke: $env:USERPROFILE" -ForegroundColor Yellow
          $targetDir = $env:USERPROFILE
        }
      }
      "2" {
        $targetDir = $srcFull
      }
      "3" {
        $customInput = (Read-Host "Masukkan path folder tujuan (contoh: D:\Backup\smada)").Trim().Trim('"').Trim("'")
        if (-not $customInput) {
          Write-Host "[!] Path folder tujuan tidak boleh kosong." -ForegroundColor Red
          return
        }
        if (-not (Test-Path -LiteralPath $customInput)) {
          try {
            $null = New-Item -ItemType Directory -Force -Path $customInput
          } catch {
            Write-Host "[!] Gagal membuat folder tujuan ($customInput): $($_.Exception.Message)" -ForegroundColor Red
            return
          }
        }
        if (-not (Test-DirectoryWritable -DirectoryPath $customInput)) {
          Write-Host "[!] Folder tujuan tidak dapat ditulisi: $customInput" -ForegroundColor Red
          return
        }
        $targetDir = (Resolve-Path -LiteralPath $customInput).Path
      }
      "0" {
        Write-Host "[i] Pengarsipan dibatalkan." -ForegroundColor Yellow
        return
      }
      default {
        Write-Host "[!] Pilihan lokasi tidak valid." -ForegroundColor Red
        return
      }
    }
  }

  if (-not (Test-DirectoryWritable -DirectoryPath $targetDir)) {
    if ($usedRootOption -and (Test-DirectoryWritable -DirectoryPath $env:USERPROFILE)) {
      Write-Host "[!] Gagal menulis ke $targetDir. Fallback otomatis ke: $env:USERPROFILE" -ForegroundColor Yellow
      $targetDir = $env:USERPROFILE
    } else {
      Write-Host "[!] Folder tujuan tidak memiliki izin tulis: $targetDir" -ForegroundColor Red
      return
    }
  }

  $zipPath = Join-Path -Path $targetDir -ChildPath $zipFileName
  Write-Host "[*] Membuat arsip bersih ke: $zipPath ..." -ForegroundColor Cyan

  $excludedDirs = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
  foreach ($dName in @('node_modules', 'dist', 'data', '.git', '.vercel', '.netlify', '.cache', 'coverage', 'tmp')) {
    $null = $excludedDirs.Add($dName)
  }

  $excludedExactFiles = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
  foreach ($fName in @('.env', '.env.local', '.gup.conf', '.gup.json', '.DS_Store', 'Thumbs.db')) {
    $null = $excludedExactFiles.Add($fName)
  }

  $excludedExtRegex = '\.(db|db-wal|db-shm|sqlite|sqlite3|sqlite-wal|sqlite-shm|zip|rar|7z|tar\.gz|tgz|log)$'

  $attemptPaths = @($zipPath)
  if ($usedRootOption -and ($targetDir -ne $env:USERPROFILE)) {
    $attemptPaths += (Join-Path -Path $env:USERPROFILE -ChildPath $zipFileName)
  }

  $finalZipPath = ""
  $archivedCount = 0

  foreach ($candidateZip in $attemptPaths) {
    $zip = $null
    $writeFailed = $false
    $isPermError = $false
    $archivedCount = 0

    try {
      if (Test-Path -LiteralPath $candidateZip) {
        Remove-Item -LiteralPath $candidateZip -Force
      }
      $zip = [System.IO.Compression.ZipFile]::Open($candidateZip, [System.IO.Compression.ZipArchiveMode]::Create)

      $dirStack = [System.Collections.Generic.Stack[string]]::new()
      $dirStack.Push($srcFull)

      while ($dirStack.Count -gt 0) {
        $currentDir = $dirStack.Pop()

        foreach ($subDir in [System.IO.Directory]::GetDirectories($currentDir)) {
          $subName = [System.IO.Path]::GetFileName($subDir)
          if ($excludedDirs.Contains($subName)) { continue }
          $dirStack.Push($subDir)
        }

        foreach ($filePath in [System.IO.Directory]::GetFiles($currentDir)) {
          $fileName = [System.IO.Path]::GetFileName($filePath)
          if ($excludedExactFiles.Contains($fileName)) { continue }
          if ($fileName -like '.env.*.local') { continue }
          if ($fileName -imatch $excludedExtRegex) { continue }

          $relPath = $filePath.Substring($srcFull.Length + 1).Replace('\', '/')
          $entryName = "$projName/$relPath"
          $null = [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
            $zip,
            $filePath,
            $entryName,
            [System.IO.Compression.CompressionLevel]::Optimal
          )
          $archivedCount++
        }
      }

      $finalZipPath = $candidateZip
    } catch [System.UnauthorizedAccessException] {
      $writeFailed = $true
      $isPermError = $true
      Write-Host "[!] Izin tulis ditolak pada $candidateZip : $($_.Exception.Message)" -ForegroundColor Yellow
    } catch {
      $writeFailed = $true
      Write-Host "[!] Gagal membuat arsip di $candidateZip : $($_.Exception.Message)" -ForegroundColor Red
    } finally {
      if ($null -ne $zip) {
        $zip.Dispose()
      }
    }

    if ($writeFailed) {
      if (Test-Path -LiteralPath $candidateZip) {
        Remove-Item -LiteralPath $candidateZip -Force -ErrorAction SilentlyContinue
      }
      if ($isPermError -and ($attemptPaths.Count -gt 1) -and ($candidateZip -eq $attemptPaths[0])) {
        Write-Host "[i] Fallback otomatis ke: $env:USERPROFILE" -ForegroundColor Yellow
        continue
      }
      return
    }

    break
  }

  if (-not $finalZipPath -or -not (Test-Path -LiteralPath $finalZipPath)) {
    Write-Host "[!] Arsip gagal dibuat." -ForegroundColor Red
    return
  }

  $fileInfo = Get-Item -LiteralPath $finalZipPath
  $sizeBytes = $fileInfo.Length
  $sizeLabel = if ($sizeBytes -ge 1MB) {
    "{0:N2} MB" -f ($sizeBytes / 1MB)
  } else {
    "{0:N1} KB" -f ($sizeBytes / 1KB)
  }

  # Verifikasi otomatis seluruh entry di dalam zip
  $forbiddenPattern = '(^|/)(node_modules|dist|data|\.git|\.vercel|\.netlify|\.cache|coverage|tmp)(/|$)|(^|/)(\.env|\.env\.local|\.env\.[^/]+\.local|\.gup\.conf|\.gup\.json|\.DS_Store|Thumbs\.db)$|\.(db|db-wal|db-shm|sqlite|sqlite3|sqlite-wal|sqlite-shm|zip|rar|7z|tar\.gz|tgz|log)$'
  $forbiddenHits = [System.Collections.Generic.List[string]]::new()
  $backslashHits = 0
  $verifyZip = $null
  try {
    $verifyZip = [System.IO.Compression.ZipFile]::OpenRead($finalZipPath)
    foreach ($entry in $verifyZip.Entries) {
      if ($entry.FullName.Contains('\')) {
        $backslashHits++
      }
      if ($entry.FullName -imatch $forbiddenPattern) {
        $forbiddenHits.Add($entry.FullName)
      }
    }
  } finally {
    if ($null -ne $verifyZip) {
      $verifyZip.Dispose()
    }
  }

  Write-Host "[OK] Arsip berhasil dibuat!" -ForegroundColor Green
  Write-Host "     Lokasi : $finalZipPath"
  Write-Host "     Ukuran : $sizeLabel ($archivedCount file)"

  if ($forbiddenHits.Count -gt 0 -or $backslashHits -gt 0) {
    Write-Host "[!] PERINGATAN VERIFIKASI: ditemukan $($forbiddenHits.Count) entri terlarang, $backslashHits separator backslash." -ForegroundColor Red
    foreach ($hit in ($forbiddenHits | Select-Object -First 15)) {
      Write-Host "     - $hit" -ForegroundColor Red
    }
  } else {
    Write-Host "[OK] Verifikasi isi arsip bersih: 0 file/folder terlarang, semua path memakai '/'." -ForegroundColor Green
  }

  if ($PassThru) {
    return $finalZipPath
  }
}

# MENU INTERAKTIF UTAMA (Anti-Crash dengan try/catch)
while ($true) {
  Write-Host "`n--- [4/4] Menu Kontrol Project (v4.0 TS + Vite React) ---" -ForegroundColor Yellow
  Write-Host "  1) Mode Development (Backend + Vite HMR: npm run dev)"
  Write-Host "  2) Build Penuh (Auto-Fallback) & Jalankan Produksi"
  Write-Host "  3) Build Backend Saja & Jalankan (cepat jika cuma edit api/*.ts)"
  Write-Host "  4) Jalankan Server Produksi Langsung (npm start)"
  Write-Host "  5) Typecheck (Backend + Frontend) & Automated Tests"
  Write-Host "  6) Edit Konfigurasi (.env.local)"
  Write-Host "  7) Jalankan Migrasi Database (npm run db:migrate)"
  Write-Host "  8) Setup / Konfigurasi GitHub Uploader"
  Write-Host "  9) Push Update ke GitHub Sekarang"
  Write-Host " 10) Arsipkan Project (.zip bersih)"
  Write-Host "  0) Keluar"
  $menu = Read-Host "Pilih menu [0-10]"

  try {
    switch ($menu) {
      "1" { npm.cmd run dev }
      "2" { npm.cmd run db:migrate; if ($LASTEXITCODE -eq 0 -and (Invoke-SafeBuild)) { npm.cmd start } }
      "3" { npm.cmd run build:backend; if ($LASTEXITCODE -eq 0) { npm.cmd start } }
      "4" { npm.cmd start }
      "5" {
        npm.cmd run typecheck
        if ($LASTEXITCODE -eq 0) { npm.cmd run typecheck:frontend }
        if ($LASTEXITCODE -eq 0) { npm.cmd test }
      }
      "6" { Start-Process notepad.exe ".env.local" -Wait }
      "7" { npm.cmd run db:migrate }
      "8" { Initialize-GitUploader }
      "9" { Invoke-GitUpload }
      "10" { Export-ProjectArchive }
      "0" { Write-Host "Selesai."; exit 0 }
      default { Write-Host "Pilihan tidak valid." -ForegroundColor Red }
    }
  } catch {
    Write-Host "[!] Terjadi error pada menu: $($_.Exception.Message)" -ForegroundColor Red
  }
}
