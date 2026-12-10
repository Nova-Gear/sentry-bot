# GOAL.md — Tujuan proyek Sentry Bot

Dokumen ini menjawab **"kita sedang menuju apa"**. Bila ada pekerjaan yang tidak
mendorong salah satu tujuan di sini, pekerjaan itu **tidak dikerjakan**.

Rujukan teknis: [`DESIGN.md`](./DESIGN.md) · [`LAYOUT.md`](./LAYOUT.md) ·
[`COMPONENTS.md`](./COMPONENTS.md) · [`GAP.md`](./GAP.md) ·
[`docs/ROADMAP-HERMES-ENGINE.md`](./docs/ROADMAP-HERMES-ENGINE.md)

---

## 1. Pernyataan tujuan

> **Sentry Bot adalah aplikasi desktop chat untuk agen AI yang memakai
> `hermes-agent` sebagai engine, dengan antarmuka mengikuti standar
> `sst/opencode` — dan hanya menampilkan apa yang benar-benar disediakan
> engine.**

Tiga klaim di dalamnya:

1. **Desktop**, bukan web. Dijalankan sebagai aplikasi macOS/Windows, bukan
   halaman browser.
2. **Hermes adalah engine.** Riwayat, konteks, tool, SOUL, skills, config —
   semuanya milik hermes. Aplikasi adalah tampilan.
3. **OpenCode adalah kiblat bentuk.** Ukuran, struktur, dan komponen diambil
   dari sana, bukan dikarang.

---

## 2. Prinsip yang tidak boleh dilanggar

| # | Prinsip | Akibat bila dilanggar |
|---|---|---|
| P1 | **Engine memegang kebenaran** | Aplikasi punya riwayat ganda → konteks model berbeda dengan yang dilihat user |
| P2 | **Tidak mengarang data** | Fitur yang terlihat meyakinkan tapi isinya palsu |
| P3 | **Bentuk mengikuti OpenCode** | UI "mirip tapi tidak sama" → koreksi berulang |
| P4 | **Satu modul per sesi kerja** | Satu perbaikan memunculkan bug di tempat lain |
| P5 | **Selesai = terukur + terlihat** | Melapor selesai padahal belum diperiksa |

Detail operasional tiap prinsip ada di `AGENTS.md` bagian *Aturan UI*.

---

## 3. Sasaran

### 3.1 Sasaran produk (yang dirasakan pengguna)

| # | Sasaran | Ukuran berhasil |
|---|---|---|
| G1 | Mengetik panjang tidak pernah hilang | Kirim gagal → teks tetap di composer |
| G2 | Riwayat selalu sama dengan yang dilihat model | `GET /api/session/hermes` = isi sesi hermes |
| G3 | Folder kerja per chat dihormati | `pwd` di chat = folder yang dipilih |
| G4 | Lampiran benar-benar sampai ke model | Model menyebut isi berkas |
| G5 | Tampilan tidak menumpuk / meluber | Audit tumpang tindih = 0 |
| G6 | Satu jendela tidak mengganggu jendela lain | Pesan masuk ke sesi jendela pengirim |
| G7 | Kegagalan dijelaskan, bukan didiamkan | Semua galat muncul di UI |

### 3.2 Sasaran teknis

| # | Sasaran | Ukuran berhasil |
|---|---|---|
| G8 | Engine tunggal | Tidak ada store yang menduplikasi data hermes |
| G9 | Bentuk sesuai kiblat | Angka elemen = `DESIGN.md` |
| G10 | Layout sesuai kiblat | Struktur = `LAYOUT.md` §1–§7 |
| G11 | Komponen dipakai ulang | Tidak ada komponen baru untuk kebutuhan di `COMPONENTS.md` |
| G12 | Batas dihormati | Fitur di `GAP.md` §2 tidak dibangun |
| G13 | Rilis bisa dibangun | `setup.exe` (Windows) & `.dmg` (macOS) dihasilkan CI |

### 3.3 Bukan sasaran

Ini sengaja **tidak** dikerjakan. Bila muncul sebagai permintaan, rujuk ke sini.

| # | Bukan sasaran | Alasan |
|---|---|---|
| N1 | Harness sendiri (agen, tool runner, memory sendiri) | Hermes sudah punya |
| N2 | Compact konteks sendiri | Hermes punya `compression` |
| N3 | Fitur di `GAP.md` §2 (sources, quotes, rollback, …) | Datanya tidak ada di hermes |
| N4 | Multi-user / kolaborasi | Aplikasi desktop pribadi |
| N5 | Sinkronisasi cloud | Di luar cakupan |
| N6 | Meniru OpenCode 100% | Mustahil: engine berbeda (`GAP.md`) |

---

## 4. Kondisi saat ini

| Aspek | Keadaan | Bukti |
|---|---|---|
| Engine | ✅ hermes gateway (`hermes serve`, port 8642) | `/api/health` → `ready` |
| Riwayat | ✅ dibaca dari API sesi hermes | `GET /api/session/hermes` |
| Compact | ✅ milik hermes (`compression` 40% → 20%) | `config.yaml` |
| Skills | ✅ `GET /v1/skills` (103 skill) | panel Skill |
| SOUL | ✅ `~/.../sentry-bot/.hermes/SOUL.md`, bisa diedit & diimpor | panel Setting |
| Folder per chat | ✅ dibekukan hermes (`policy.cwd`) | `pwd` = folder sesi |
| Lampiran | ✅ gambar `--image`, dokumen via prompt | model menyebut isi berkas |
| Markdown | ✅ `marked` + render Svelte (tanpa `{{@html}}`) | blok kode/tabel |
| Bentuk UI | ✅ pill 32px/r8/p10, menu 160px/item 28px, badge 16px, tombol ikon 20×20 | commit `3de0bc7`, `afd59f5` |
| Layout | ✅ sidebar dua lapis, bilah status dihapus, kanvas 744px | commit `3e181f4`, `639c1a7`, `d473ea3` |
| Kelengkapan data | ✅ pin, biaya/token, tool tooltip, hitung subagent | commit `0f5f495`, `392c922`, `f5a1a02` |
| Audit UI | ✅ tumpang tindih 0, teks meluber 0, console error 0 | diukur 11 Des 2026 |
| Rilis | ⚠️ binary Windows ada, installer belum dibangun ulang | — |

---

## 5. Prioritas

Urutan kerja. **Kerjakan dari atas**, jangan melompat.

### Tahap 1 — Selesaikan bentuk (tanpa data baru) ✅ SELESAI
Semua di `GAP.md` §3 (B1–B15). Tidak ada ketergantungan engine.

1. ✅ Pill composer — 32px, radius 8, padding 10, gap 8, font 13, elevasi
2. ✅ Ukuran tombol & tombol ikon — kontrol 28px, ikon salin/tutup 20×20
3. ✅ Tutup panel sebagai anak header — stabil, 1 tombol, tidak menimpa judul
4. ✅ `text-shimmer` — sapuan 1200ms, reduced-motion dimatikan
5. ✅ `progress-circle` — 14×14, rotasi −90°, transisi 0.35s
6. ✅ Menu 160px/item 28px, badge 16px/r2/f11

### Tahap 2 — Layout ✅ SELESAI
7. ✅ Sidebar dua lapis — judul, lalu waktu · model (dari hermes)
8. ✅ Bilah status dihapus; indikator konteks pindah ke header
9. ✅ Kanvas 744px, gutter 12px; tepi composer = tepi linimasa (selisih 0)

### Tahap 3 — Kelengkapan data yang ada ✅ SELESAI
10. ✅ Pin sesi — `PATCH /api/sessions/{id}` hermes (terverifikasi sinkron)
11. ✅ Biaya & token sesi di header (`$0.0015  3.512→737`)
12. ✅ Tool card — detail dipotong + tooltip isi penuh
13. ✅ Subagent dihitung dari `parent_session_id` (hitung saja, GAP.md P2)

### Tahap 4 — Rilis ⬜ BERIKUTNYA
14. Bangun ulang installer Windows setelah semua perubahan
15. Uji pasang di mesin bersih

Butuh: tag `v*` baru dipush, atau `workflow_dispatch` di GitHub Actions.

**Pemicu rilis otomatis:** commit harus dibuat dengan identitas yang terhubung
ke akun GitHub pemilik repo. Commit ber-email lokal (mis.
`dev@sentrybot.local`) membuat GitHub tidak mengenali penulisnya dan workflow
menunggu persetujuan manual — run berhenti di status `queued` tanpa pernah
mulai.

---

## 6. Definisi berhasil keseluruhan

Proyek dianggap **mencapai tujuan** bila semua benar:

- [x] Tidak ada bug yang bisa dideteksi sendiri terbawa sampai dilaporkan user
      → tumpang tindih 0, teks meluber 0, console error 0 (diukur 11 Des 2026)
- [x] Bentuk UI = `DESIGN.md` (angka terukur)
      → pill 32/r8/p10/g8/13, menu 160/item 28, badge 16/r2/f11, ikon 20×20
- [x] Layout = `LAYOUT.md` (struktur sebanding)
      → sidebar dua lapis, tanpa bilah status, kanvas 744, tepi sejajar
- [x] Tidak ada data yang dikarang (`GAP.md` dipatuhi)
      → sources/quotes/rollback tidak dibangun; subagent hanya dihitung
- [x] Satu jendela tidak mengganggu jendela lain
      → diuji dua jendela (11 Des 2026): pesan tab A hanya masuk sesi tab A,
        pesan tab B hanya masuk sesi tab B; tidak ada yang menyilang
- [ ] Installer bisa dipasang dan dipakai di Windows & macOS
      → binary Windows ada; installer belum dibangun ulang
- [x] `smoke`, `e2e`, `tsc`, build hijau
      → 21/21, 46/46, 0 error, build ok

---

## 7. Cara dokumen ini dirawat

- **Bukan sasaran (N1–N6) tidak berubah** tanpa keputusan eksplisit pengguna.
- **Prioritas (§5)** boleh berubah; alasan perubahan dicatat di commit.
- Bila sebuah sasaran tercapai, tandai dan sebutkan buktinya di commit —
  bukan sekadar hapus.
- Bila muncul pekerjaan yang tidak ada di §3, **hentikan** dan tanyakan dulu:
  ini sasaran baru, atau melanggar §3.3?
