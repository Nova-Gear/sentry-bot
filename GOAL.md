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
| Bentuk UI | ⚠️ sebagian, masih ada selisih dari kiblat | `DESIGN.md` |
| Layout | ⚠️ sidebar & status bar belum sesuai `LAYOUT.md` §8 | — |
| Rilis | ⚠️ binary Windows ada, installer belum dibangun ulang | — |

---

## 5. Prioritas

Urutan kerja. **Kerjakan dari atas**, jangan melompat.

### Tahap 1 — Selesaikan bentuk (tanpa data baru)
Semua di `GAP.md` §3 (B1–B15). Tidak ada ketergantungan engine.

1. Pill composer (`LAYOUT.md` §4, `COMPONENTS.md` §1)
2. Tombol & tombol ikon ke ukuran sumber (24/28/32, 20/24/28)
3. Tutup panel sebagai anak header (sudah, pastikan stabil)
4. `text-shimmer` untuk status proses
5. `progress-circle` untuk indikator konteks
6. Menu, badge, avatar, tooltip ke angka sumber

### Tahap 2 — Layout
Keputusan di `LAYOUT.md` §9 harus diambil dulu.

7. Sidebar → daftar sesi berlapis (judul + waktu + model)
8. Bilah status: hapus dari dasar jendela, pindahkan ke baris sesi
9. Composer dock menempel (sudah) + `--session-timeline-inset`

### Tahap 3 — Kelengkapan data yang ada
10. Pin / arsip sesi
11. Biaya & token per sesi
12. Tool card lengkap dari `tool_calls`
13. Daftar subagent (`parent_session_id`)

### Tahap 4 — Rilis
14. Bangun ulang installer Windows setelah semua perubahan
15. Uji pasang di mesin bersih

---

## 6. Definisi berhasil keseluruhan

Proyek dianggap **mencapai tujuan** bila semua benar:

- [ ] Tidak ada bug yang bisa dideteksi sendiri terbawa sampai dilaporkan user
      (tumpang tindih, teks meluber, console error)
- [ ] Bentuk UI = `DESIGN.md` (angka terukur)
- [ ] Layout = `LAYOUT.md` (struktur sebanding)
- [ ] Tidak ada data yang dikarang (`GAP.md` dipatuhi)
- [ ] Satu jendela tidak mengganggu jendela lain
- [ ] Installer bisa dipasang dan dipakai di Windows & macOS
- [ ] `smoke`, `e2e`, `tsc`, build hijau

---

## 7. Cara dokumen ini dirawat

- **Bukan sasaran (N1–N6) tidak berubah** tanpa keputusan eksplisit pengguna.
- **Prioritas (§5)** boleh berubah; alasan perubahan dicatat di commit.
- Bila sebuah sasaran tercapai, tandai dan sebutkan buktinya di commit —
  bukan sekadar hapus.
- Bila muncul pekerjaan yang tidak ada di §3, **hentikan** dan tanyakan dulu:
  ini sasaran baru, atau melanggar §3.3?
