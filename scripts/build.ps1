<#
.SYNOPSIS
    Build installer Windows (.exe) untuk Sentry Bot.

.DESCRIPTION
    Menjalankan urutan yang sama dengan CI (.github/workflows/release.yml):
      1. cek prasyarat
      2. install dependencies
      3. build web (Vite)
      4. build backend sidecar (.exe)
      5. bundle installer NSIS via Tauri

    Prasyarat yang diperiksa (semua diambil dari konfigurasi proyek, bukan asumsi):
      - Bun 1.3.6+            (build web + backend; CI memakai 1.3.6)
      - Rust >= 1.80          (Cargo.toml: rust-version = "1.80")
      - target x86_64-pc-windows-msvc
      - MSVC Build Tools      (linker untuk tauri + windows-sys)
      - Tauri CLI 2.x         (devDependency @tauri-apps/cli ^2.9.0)
      - WebView2 Runtime      (Windows 10; Windows 11 sudah ada)
      - NSIS                  (diunduh otomatis oleh Tauri v2)

    Hasil:
      apps\desktop\src-tauri\target\x86_64-pc-windows-msvc\release\bundle\nsis\*-setup.exe

.PARAMETER SkipPrereq
    Lewati pemeriksaan prasyarat (bila sudah yakin terpasang).

.PARAMETER Debug
    Build mode debug (lebih cepat, tanpa optimasi).

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts\build.ps1

.EXAMPLE
    .\scripts\build.ps1 -Debug
#>

[CmdletBinding()]
param(
    [switch]$SkipPrereq,
    [switch]$Debug
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$minBun = [version]'1.0.0'
$minRust = [version]'1.80.0'
$masalah = @()

function Tulis($pesan) { Write-Host "[build] $pesan" -ForegroundColor Cyan }
function Peringatan($pesan) { Write-Host "[build] PERINGATAN: $pesan" -ForegroundColor Yellow; $script:masalah += $pesan }
function Gagal($pesan) {
    Write-Host "[build] GAGAL: $pesan" -ForegroundColor Red
    exit 1
}

# ------------------------------------------------------------------ cek versi
function AmbilVersi($teks) {
    if ($teks -match '(\d+)\.(\d+)(?:\.(\d+))?') {
        $patch = if ($matches[3]) { $matches[3] } else { '0' }
        return [version]"$($matches[1]).$($matches[2]).$patch"
    }
    return $null
}

if (-not $SkipPrereq) {
    Tulis 'Memeriksa prasyarat...'

    # 1. Bun ---------------------------------------------------------------
    if (-not (Get-Command bun -ErrorAction SilentlyContinue)) {
        Gagal 'Bun tidak ditemukan. Pasang: powershell -c "irm bun.sh/install.ps1 | iex"'
    }
    $bunVer = AmbilVersi (bun --version)
    if ($bunVer -and $bunVer -lt $minBun) {
        Peringatan "Bun $bunVer terlalu lama (minimal $minBun). Perbarui: bun upgrade"
    }
    Tulis "  Bun $bunVer"

    # 2. Rust + target -----------------------------------------------------
    if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
        Gagal 'Rust tidak ditemukan. Pasang dari https://rustup.rs (pilih MSVC toolchain).'
    }
    $rustVer = AmbilVersi (rustc --version)
    if ($rustVer -and $rustVer -lt $minRust) {
        Gagal "Rust $rustVer terlalu lama; Cargo.toml mensyaratkan >= $minRust. Jalankan: rustup update stable"
    }
    Tulis "  Rust $rustVer (min $minRust)"

    $targets = (rustup target list --installed) -join ' '
    if ($targets -notmatch 'x86_64-pc-windows-msvc') {
        Tulis '  menambah target x86_64-pc-windows-msvc...'
        rustup target add x86_64-pc-windows-msvc
        if ($LASTEXITCODE -ne 0) { Gagal 'gagal menambah target MSVC' }
    }
    Tulis '  target x86_64-pc-windows-msvc siap'

    # 3. MSVC Build Tools --------------------------------------------------
    $vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
    if (Test-Path $vswhere) {
        $vs = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath 2>$null
        if ([string]::IsNullOrWhiteSpace($vs)) {
            Peringatan 'C++ Build Tools tidak terdeteksi. Pasang "Desktop development with C++" di Visual Studio Installer bila build gagal di linker.'
        }
        else {
            Tulis "  MSVC: $vs"
        }
    }
    else {
        Peringatan 'vswhere tidak ditemukan. Pastikan Visual Studio Build Tools + workload C++ terpasang.'
    }

    # 4. Tauri CLI (devDependency) ----------------------------------------
    if (-not (Test-Path 'node_modules')) {
        Tulis '  node_modules belum ada; Tauri CLI diperiksa setelah bun install.'
    }
    else {
        $tauriCli = 'node_modules\.bin\tauri.cmd'
        if (Test-Path $tauriCli) {
            $tv = AmbilVersi (& $tauriCli --version 2>$null | Select-Object -First 1)
            Tulis "  Tauri CLI $tv"
        }
        else {
            Peringatan 'Tauri CLI tidak ada di node_modules; akan dipasang oleh bun install.'
        }
    }

    # 5. WebView2 Runtime --------------------------------------------------
    $chaveWv2 = @(
        'HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
        'HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
    )
    $wv2 = $null
    foreach ($k in $chaveWv2) {
        $wv2 = Get-ItemProperty $k -ErrorAction SilentlyContinue
        if ($null -ne $wv2) { break }
    }
    if ($null -eq $wv2) {
        Peringatan 'WebView2 Runtime tidak terdeteksi (umum di Windows 10). Unduh: https://developer.microsoft.com/microsoft-edge/webview2/ . Installer tetap dibuat; aplikasi butuh runtime ini untuk jalan.'
    }
    else {
        Tulis "  WebView2 $($wv2.pv)"
    }

    # 6. NSIS: Tauri v2 mengunduh NSIS sendiri saat bundling.
    Tulis '  NSIS: akan diunduh otomatis oleh Tauri saat bundling'

    if ($masalah.Count -gt 0) {
        Write-Host ''
        Write-Host '  Ada peringatan di atas. Build dilanjutkan.' -ForegroundColor Yellow
        Write-Host ''
    }
}

# ------------------------------------------------------------- dependencies
Tulis 'Memasang dependencies (bun install)...'
bun install --frozen-lockfile
if ($LASTEXITCODE -ne 0) { Gagal 'bun install gagal' }

# ------------------------------------------------------------------- web
Tulis 'Build web (Vite)...'
bun run build:web
if ($LASTEXITCODE -ne 0) { Gagal 'build web gagal' }

$dist = 'apps\web\dist\index.html'
if (-not (Test-Path $dist)) { Gagal "hasil build web tidak ditemukan: $dist" }
Tulis '  web dist siap'

# -------------------------------------------------------- backend sidecar
Tulis 'Build backend sidecar (.exe)...'
Push-Location apps\server
bun run build:windows-x64
$sidecarOk = $LASTEXITCODE -eq 0
Pop-Location
if (-not $sidecarOk) { Gagal 'build backend gagal' }

$sidecar = 'apps\desktop\src-tauri\binaries\sentry-bot-server-x86_64-pc-windows-msvc.exe'
if (-not (Test-Path $sidecar)) { Gagal "sidecar tidak ditemukan: $sidecar" }
$sizeMb = [math]::Round((Get-Item $sidecar).Length / 1MB, 1)
Tulis "  sidecar siap ($sizeMb MB)"

# --------------------------------------------------- desktop bundle (NSIS)
Tulis 'Bundle installer Tauri (NSIS)... pertama kali bisa lama (kompilasi Rust + unduh NSIS).'
Push-Location apps\desktop
if ($Debug) {
    bun run tauri build -- --target x86_64-pc-windows-msvc --debug --bundles nsis
}
else {
    bun run tauri build -- --target x86_64-pc-windows-msvc --bundles nsis
}
$bundleOk = $LASTEXITCODE -eq 0
Pop-Location
if (-not $bundleOk) {
    Gagal 'bundle Tauri gagal (periksa log: linker/MSVC, WebView2, atau NSIS)'
}

# ------------------------------------------------------------------ hasil
$nsisDir = 'apps\desktop\src-tauri\target\x86_64-pc-windows-msvc\release\bundle\nsis'
$installer = Get-ChildItem $nsisDir -Filter '*setup.exe' -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1

if ($null -eq $installer) {
    Gagal "installer tidak ditemukan di $nsisDir"
}

Write-Host ''
Write-Host '  BUILD BERHASIL' -ForegroundColor Green
Write-Host "  Installer : $($installer.FullName)"
Write-Host "  Ukuran    : $([math]::Round($installer.Length / 1MB, 1)) MB"
Write-Host ''
