# Sentry Bot

Desktop AI agent untuk **macOS (Apple Silicon)** dan **Windows (x64)**, dibangun
dengan Tauri 2 + Bun + Svelte 5.

> Status: **Aplikasi macOS ter-build dan berjalan** — `Sentry Bot.app` (59 MB)
> dengan backend & engine bekerja end-to-end. Windows siap di-build di CI.

---

## Core yang sudah berfungsi

```
UI / klien WebSocket
  → backend Bun (:7683)  /ws + /api/*
    → hermes gateway (:8642)  POST /v1/responses  (SSE)
      → provider (DeepSeek)
```

| Kapabilitas                    | Status | Bukti                                                                 |
| ------------------------------ | ------ | --------------------------------------------------------------------- |
| Chat streaming per token       | ✅     | respons `PONG` diterima token-by-token                                |
| Tool call + activity           | ✅     | `terminal` dipanggil, `running` → `ok`                                |
| Lanjut konteks antar turn      | ✅     | `previous_response_id`                                                |
| Hentikan generasi              | ✅     | `AbortController` → simpan teks parsial                               |
| Error provider terbaca         | ✅     | 403/401/402 diterjemahkan ke pesan actionable                         |
| Sesi persisten                 | ✅     | file JSON atomik per sesi                                             |
| API key dari keychain/env/.env | ✅     | tidak pernah ditulis ke config                                        |
| **Terminal PTY interaktif**    | ✅     | `Bun.Terminal`; state shell bertahan                                  |
| **Upload lampiran**            | ✅     | `.md` diterima, `.exe` ditolak, batas 25 MB                           |
| **File workspace**             | ✅     | listing + baca file; traversal diblokir                               |
| **Lampiran ke model**          | ✅     | model membaca isi file (`RAHASIA_...` terbaca)                        |
| **Paste gambar & drag-drop**   | ✅     | clipboard → upload → chip lampiran                                    |
| **Workdir per sesi**           | ✅     | validasi folder, persist di file sesi                                 |
| **MCP client**                 | ✅     | tambah/hapus server stdio & HTTP; agent memakai 18 tool dari 1 server |
| **Activity pane**              | ✅     | live running→ok, tersimpan di sesi (tahan reload)                     |
| **File browser**               | ✅     | navigasi folder + buka file ke diff viewer                            |
| **Signing macOS**              | ✅     | ad-hoc penuh, `codesign --verify --deep` valid, sidecar smoke test    |
| **Paket .dmg**                 | ✅     | 25 MB, app ter-sign di dalamnya, diuji jalan dari DMG                 |
| **Editor file**                | ✅     | edit + simpan (`Cmd+S`), deteksi konflik, batas 2 MB                  |
| **Persona (SOUL)**             | ✅     | dibaca dari `~/.hermes/SOUL.md`; aplikasi tidak menyimpan salinan     |
| **MCP trust**                  | ✅     | `untrusted` wajib approval; default aplikasi = `untrusted`            |
| **Diff viewer**                | ✅     | snapshot baseline + LCS, `+n/−n`                                      |

### Alur engine

**Prinsip: hermes adalah sumber kebenaran.** Riwayat, konteks, pemadatan,
tool, SOUL, skills, dan plugins semuanya milik hermes. Sentry Bot hanya
menampilkan dan meneruskan perintah.

1. `hermes gateway run` dijalankan sebagai proses anak dengan
   `API_SERVER_ENABLED=true` (`HERMES_HOME` = folder data aplikasi).
2. Backend menunggu `/health` lalu menandai gateway `ready`.
3. Sesi baru → `hermes chat --oneshot --in <folder> --source oneshot`.
   Folder per chat dibekukan hermes (`policy.cwd`) dan dipakai otomatis pada
   `--resume` berikutnya; aplikasi tidak mengirim folder tiap turn.
4. Turn berikutnya → `hermes chat --resume <session_id>`.
5. Riwayat ditampilkan dari `GET /api/sessions/{id}/messages` hermes
   (`/api/session/hermes`), termasuk tool call dan reasoning.
6. Pemadatan konteks diatur hermes (`compression` di `config.yaml`:
   ambang 40%, sasaran 20%, `protect_last_n: 20`). Aplikasi **tidak** punya
   mekanisme compact sendiri.
7. Skills dibaca dari `GET /v1/skills`; dikelola `hermes skills`.

Saat gateway mati, daftar sesi dan riwayat tetap tampil dari cache lokal
(indeks tampilan), keduanya ditandai agar tidak dikira data terbaru.

Event SSE dipetakan:
   - `response.output_text.delta` → `assistant-delta`
   - `output_item.added` (`function_call`) → `activity` running
   - `output_item.added` (`function_call_output`) → `activity` ok
   - `response.failed` → error (pesan diambil dari `response.error`)

---

## Arsitektur

```
Sentry Bot.app / Sentry Bot.exe     (Tauri 2, Rust)
  ├─ spawn sidecar backend
  ├─ tunggu baris "READY http://..." di stdout
  └─ window native memuat UI

backend Bun (sidecar, executable mandiri)
  ├─ /api/*  → config, sesi, file, terminal
  ├─ /ws     → chat streaming
  └─ engine hermes (proses terpisah)

UI Svelte 5 → di-serve oleh backend / Vite saat dev
```

**Kenapa dua runtime:** UI dan backend aplikasi ditulis penuh di TypeScript
(compile jadi satu executable per OS lewat Bun). Engine agent `hermes-agent`
adalah produk pihak ketiga berbasis Python — ia **dipanggil sebagai proses**,
bukan ditulis ulang.

---

## Struktur

```
sentry-bot/
├── apps/
│   ├── desktop/            # Tauri 2 shell (Rust + config bundling)
│   │   └── src-tauri/
│   │       ├── src/        # launcher sidecar (lib.rs, main.rs)
│   │       ├── binaries/   # sidecar hasil build (git-ignored)
│   │       └── tauri.conf.json
│   ├── server/             # backend Bun
│   │   ├── src/
│   │   │   ├── platform.ts        # SATU-SATUNYA tempat beda OS
│   │   │   ├── index.ts           # Bun.serve + WebSocket
│   │   │   ├── agent/             # deteksi & runner hermes
│   │   │   ├── routes/            # HTTP + CORS
│   │   │   ├── ws/                # hub & handler socket
│   │   │   └── store/             # config JSON atomik
│   │   ├── scripts/build.ts       # compile per target-triple
│   │   └── test/                  # bun:test
│   └── web/                # Svelte 5 + Vite
│       └── src/
│           ├── App.svelte
│           ├── lib/api/           # klien REST
│           ├── lib/stores/        # state runes
│           ├── lib/components/    # komponen kecil
│           ├── lib/features/      # chat, session
│           └── styles/            # hanya token + reset
└── packages/shared-types/  # kontrak tipe FE ↔ BE
```

---

## Aturan kode

Proyek ini mengikuti **KISS** dan **clean code**. Aturan yang ditegakkan:

| Aturan                           | Penerapan                                                  |
| -------------------------------- | ---------------------------------------------------------- |
| Satu file = satu tanggung jawab  | `platform.ts` cuma soal OS, `respond.ts` cuma soal respons |
| Hanya `platform.ts` yang tahu OS | Tidak ada `if (isWindows)` di modul lain                   |
| Tipe dibagi, bukan diduplikasi   | `packages/shared-types` satu sumber                        |
| Tanpa `any`                      | TypeScript `strict` + `noExplicitAny`                      |
| Config disimpan atomik           | tulis `*.tmp` lalu rename                                  |
| API key tidak di file config     | keychain OS (fase berikutnya)                              |
| Arah dependensi satu arah        | `components → features → stores → api`                     |
| Tanpa CSS global selain token    | style ter-scope per komponen                               |

Biome menegakkan format + lint. `bun run lint` harus bersih sebelum commit.

---

## Memulai

Prasyarat: **Bun ≥ 1.3**.

```bash
bun install

# backend (terminal 1)
bun run dev:server

# frontend (terminal 2)
bun run dev:web
```

Buka `http://localhost:5173`. Vite mem-proxy `/api` dan `/ws` ke backend,
sehingga tidak ada masalah CORS saat dev.

Cek cepat server:

```bash
curl http://127.0.0.1:7683/api/health
curl http://127.0.0.1:7683/api/config
```

---

## Build

### Backend sidecar (bisa dari OS mana saja)

```bash
bun run build:server:mac   # → binaries/sentry-bot-aarch64-apple-darwin
bun run build:server:win   # → binaries/sentry-bot-x86_64-pc-windows-msvc.exe
```

### Aplikasi desktop

Butuh **Rust** (belum terpasang di mesin ini).

```bash
# macOS Apple Silicon
bun run app:build:mac

# Windows (dari Windows, paling andal)
bun run app:build:win

# Windows dari macOS (eksperimental, NSIS saja)
brew install nsis llvm
export PATH="/opt/homebrew/opt/llvm/bin:$PATH"
rustup target add x86_64-pc-windows-msvc
cargo install --locked cargo-xwin
cd apps/desktop && bun run build:win:cross
```

CI (`.github/workflows/release.yml`) membangun kedua platform di runner native
saat push tag `v*`.

### Installer tanpa PC Windows

Build Windows bisa dijalankan dari macOS lewat GitHub Actions:

1. Buka tab **Actions** → workflow **release** → **Run workflow**.
2. Tunggu job `build (windows-latest, …)` selesai.
3. Unduh artifact **`sentry-bot-windows-x64`** → berisi `*-setup.exe`.

Tiap OS hanya membangun bundler yang relevan (macOS: `dmg`, Windows: `nsis`),
karena `msi` membutuhkan WiX dan tidak dapat dibuat di macOS.

---

## Data & konfigurasi

| Item         | macOS                                                         | Windows                 |
| ------------ | ------------------------------------------------------------- | ----------------------- |
| Data app     | `~/Library/Application Support/sentry-bot/`                   | `%APPDATA%\sentry-bot\` |
| Port backend | `127.0.0.1:7683`                                              | sama                    |
| Env override | `SENTRY_BOT_PORT`, `SENTRY_BOT_HOST`, `SENTRY_BOT_HERMES_BIN` | sama                    |

Hermes dideteksi otomatis dari `bin/`, PATH, dan lokasi instalasi resmi.

---

## Verifikasi yang sudah lolos

| Cek                                  | Hasil                                           |
| ------------------------------------ | ----------------------------------------------- |
| `bun test`                           | 129 test lulus                                  |
| `biome check`                        | 0 error (3 warning nama field protokol di test) |
| `tsc --noEmit` (server, web, types)  | lulus                                           |
| Build backend **Windows** dari macOS | `PE32+ x86-64`                                  |
| Build backend **macOS**              | `Mach-O arm64`                                  |
| Chat end-to-end (model sungguhan)    | jawaban streaming diterima                      |
| Tool call end-to-end                 | `terminal` → `sentry-ok` (exit 0), activity ok  |
| Console browser                      | 0 error, 0 warning                              |
| Bundle FE                            | ~59 KB JS (23 KB gzip)                          |

### Smoke test API (setelah audit perbaikan)

```bash
bun run dev:server        # server di :7683
python3 scripts/smoke-test.py
```

Hasil terakhir: **20/20 PASS** — config, agent mode/limit/approval, sesi, workdir,
persona (60k char), MCP tambah/hapus, cache status engine, hapus sesi (file benar-benar
hilang), status & sumber API key.

| Fitur baru yang terverifikasi | Bukti |
| --- | --- |
| Mode agent **Plan** | agent menolak menulis file, hanya menyajikan rencana |
| Mode agent **Build** | `/tmp/BUILD_TEST.txt` benar-benar dibuat berisi `halo` |
| Batas langkah & approval | tertulis `max_turns`/`approvals.mode` di `config.yaml` hermes |
| Hapus kunci API | `DELETE /api/api-key` → keychain bersih |
| Sumber kunci transparan | `/api/api-key` → `source: keychain`/`dotenv`/`env` |
| Chat end-to-end lewat UI | "balas satu kata OK" → `OK`, 0 console error |
| Sidebar di jendela 756px | tampil penuh (sebelumnya hilang) |

Perbaikan stabilitas gateway: key gateway kini **persisten** (bukan acak tiap start),
`api_key` tidak hilang saat ganti model, penanda restart-loop hermes dibersihkan, dan
chat menunggu gateway siap alih-alih langsung menolak.

---

## Fase berikutnya

1. **Notarization** (butuh Apple Developer ID berbayar — ditunda).
2. **Windows signing**: `signtool` + sertifikat EV di CI.
3. **Computer-use** (Step 2).

### Catatan multi-instance gateway
Batasan hermes **bukan** "satu gateway per mesin", melainkan **satu gateway
per `HERMES_HOME`**. Diuji: dua gateway berjalan bersamaan di port berbeda
(8642 + 8655) dari dua home terpisah. Jadi beberapa profil/instalasi bisa
hidup bersama selama memakai home & port berbeda.

### Catatan keamanan MCP
`API_SERVER_KEY` ditolak hermes bila < 16 karakter (guard melawan RCE).
Aplikasi memakai 48 hex acak. Server MCP default `trust: untrusted` sehingga
tool yang menulis wajib approval — teruji: setelah ditolak, file tidak dibuat.

### Signing & paket macOS

```
./scripts/sign-macos.sh "Sentry Bot.app"                       # ad-hoc
./scripts/package-macos.sh                                     # .app → sign → .dmg
./scripts/package-macos.sh --identity "Developer ID Application: …"
```
Urutannya penting: **sign dulu, baru bungkus DMG**. Kalau DMG dibuat dari .app
yang belum di-sign lengkap, penerima mendapat signature rusak.

Catatan untuk penerima ada di `dist/CARA-PASANG.md`.
Skrip menandatangani sidecar lebih dulu dengan `entitlements.plist` (wajib
`allow-jit`; tanpa itu Bun mati dengan "Ran out of executable memory"), lalu
bundle utama, lalu menjalankan smoke test sidecar.

### Catatan instalasi engine

Installer resmi **selalu** diarahkan ke folder data aplikasi
(`HERMES_HOME`, `HERMES_INSTALL_DIR`, `HOME`), sehingga instalasi hermes milik
user di `~/.hermes` tidak pernah diubah. Bila sudah ada instalasi user,
aplikasi memakainya lebih dulu dan hanya menawarkan instalasi terpisah.
5. **Native**: folder picker, notifikasi, menu per OS.
6. **Computer-use** (Step 2): AX + CGEvent (macOS), SendInput (Windows).
