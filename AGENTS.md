# AGENTS.md — Sentry Bot

Panduan untuk agent AI yang bekerja di repo ini. Baca sebelum mengubah kode.

**Arah proyek ada di [`GOAL.md`](./GOAL.md).** Bila pekerjaan tidak mendorong
salah satu sasaran di sana, jangan dikerjakan.

## Prinsip utama: hermes adalah engine, aplikasi adalah tampilan

Sentry Bot **bukan** harness agen. Ini klien desktop untuk `hermes-agent`.

| Aspek | Pemilik | Jangan dibuat ulang di aplikasi |
|---|---|---|
| Riwayat percakapan | hermes (`state.db`, `/api/sessions`) | ❌ jangan simpan sebagai sumber kebenaran |
| Pemadatan konteks | hermes (`compression` di `config.yaml`) | ❌ jangan implementasi compact sendiri |
| Tools / toolset | hermes (`-t`, `toolsets.py`) | ❌ jangan bikin tool runner sendiri |
| SOUL / persona | `~/.hermes/SOUL.md` | ❌ jangan simpan persona lokal |
| Skills | `~/.hermes/skills/`, `GET /v1/skills` | ❌ jangan simpan salinan skill |
| Plugins | `hermes plugins` | ❌ |
| Config model/provider | `~/.hermes/config.yaml` | ❌ |
| Folder kerja per chat | hermes (`policy.cwd`, dibekukan saat sesi dibuat) | ❌ jangan kirim cwd tiap turn |

Aplikasi boleh menyimpan: indeks tampilan (id sesi ↔ judul), preferensi UI,
dan cache agar sidebar tetap hidup saat gateway mati.

## Aturan UI (mengikat, bukan saran)

**Kiblat tunggal: `sst/opencode`.** Angka dan struktur ada di
[`DESIGN.md`](./DESIGN.md), [`LAYOUT.md`](./LAYOUT.md), dan
[`COMPONENTS.md`](./COMPONENTS.md). Tidak ada kiblat kedua.

**Kalau hermes tidak menyediakan datanya → fitur di-skip dan dicatat di
[`GAP.md`](./GAP.md).** Dilarang mengarang data, menurunkannya dari field lain,
atau menyimpan salinannya di aplikasi supaya UI "terlihat lengkap".

1. **Sumber, bukan ingatan.** Komponen UI wajib diambil dari berkas OpenCode
   yang nyata. Dilarang menulis dari "pemahaman tampilan". Sebelum menulis kode,
   sebutkan: berkas sumber, markup yang diambil, CSS yang diambil.
2. **CSS apa adanya.** Angka (tinggi, radius, padding, gap, font) tidak boleh
   diubah tanpa menyebutnya lebih dulu sebagai penyimpangan (§8 DESIGN.md).
3. **Larangan `absolute`** untuk tombol yang di sumbernya bagian dari alur
   (header, footer). Kesalahan nyata: tombol tutup menimpa judul panel.
4. **Satu modul per sesi.** Dilarang menyentuh lebih dari satu modul UI, dan
   dilarang mengubah komponen dasar bersama (`button`, `sheet`, `dialog`,
   `sidebar`) untuk memperbaiki satu kasus.
5. **Definisi selesai** (harus SEMUA, bukan sebagian): struktur sebanding
   sumber · angka terukur = DESIGN.md · tumpang tindih elemen interaktif = 0 ·
   tidak ada teks meluber · console error = 0 · **sudah dilihat** lewat
   screenshot. Satu gagal = **belum selesai**, dilarang melapor selesai.
6. **Dilarang menambah lapisan penilai lain** (skill UX, persona, heuristik,
   ambang performa) sebagai pengganti perbandingan dengan sumber. Alat ukur yang
   boleh: `tsc`, build, console, ukuran elemen — semuanya pembanding terhadap
   angka OpenCode.
7. **Jangan ulang perbaikan yang sama dua kali** tanpa menyebut apa yang salah
   pada percobaan sebelumnya.

## Aturan kerja

1. **Baca sumber hermes sebelum mendesain.** Kode hermes ada di
   `~/.hermes/hermes-agent` (bukan di repo ini). Docs: hermesagent.com/docs.
2. **Verifikasi sebelum menulis kode.** Jangan mengasumsikan perilaku endpoint.
   Uji dengan `curl` ke gateway (`http://127.0.0.1:8642`).
3. **Jangan menambal gejala.** Kalau sebuah fitur sudah ada di hermes, pakai
   itu — jangan menulis versi sendiri lalu mengejar bugnya.
4. **Bahasa komentar & UI: Indonesia**, sentence case untuk label.
5. Setiap perubahan harus punya bukti terukur, bukan hanya "build lolos".

## Batas yang sudah terverifikasi

- `SURFACES` hermes = `cli`, `tui`, `gui`, `acp`, `tool`, `oneshot`.
  `--source` di luar itu **ditolak** dan `session_id` menjadi kosong.
  Aplikasi memakai `oneshot`.
- `/v1/runs` **tidak** menerima `cwd`; folder hanya bisa ditetapkan saat
  membuat sesi (CLI `--in` atau `/api/pty?cwd=`).
- API server memakai satu `TERMINAL_CWD` global, bukan cwd per sesi.
- `system` role di `input` array **diabaikan**; pakai `instructions`.
- `tools` dari klien diabaikan; toolset selalu milik hermes.

## Perintah penting

```bash
bun run dev                 # server :7683 + web :5273
python3 scripts/smoke-test.py
python3 scripts/e2e-test.py
(cd apps/server && bun run check)   # tsc
(cd apps/web && bun run build)
```

## File yang sering disentuh

| File | Isi |
|---|---|
| `apps/server/src/ws/chat-dispatcher.ts` | alur turn: kirim prompt, stream, simpan |
| `apps/server/src/agent/agent-cli.ts` | runner `hermes chat` (folder, resume, toolset) |
| `apps/server/src/agent/hermes-sessions.ts` | klien API sesi hermes (riwayat, rename, hapus, skills) |
| `apps/server/src/routes/session-route.ts` | route sesi + `GET /api/session/hermes` |
| `apps/web/src/lib/features/chat/MarkdownView.svelte` | render markdown (parser `marked`) |
| `docs/ROADMAP-HERMES-ENGINE.md` | status migrasi ke hermes-as-engine |
| `DESIGN.md` | token warna, tipografi, ukuran tombol, definisi "selesai" UI |
| `LAYOUT.md` | struktur layout OpenCode (sidebar, timeline, composer, header) |
| `COMPONENTS.md` | daftar komponen OpenCode yang bisa dipakai ulang + ukurannya |
| `GAP.md` | fitur OpenCode yang di-skip karena hermes tidak menyediakan datanya |
| `GOAL.md` | tujuan, sasaran, bukan sasaran, prioritas kerja |

## Yang sudah dihapus — jangan dihidupkan lagi

`auto-compact.ts`, `compact-route.ts`, `persona-store`, `skill-store`,
`plugin-store`, `agent-store`, `subagent.ts`, `agent-permissions.ts`,
`AgentPicker`, `PersonaPicker`, `PluginPicker`.

Semuanya menyimpan salinan data milik hermes atau mengimplementasikan ulang
fitur hermes. Menambahkannya kembali = mengulang kesalahan yang sama.
