# GAP.md — Fitur OpenCode yang di-skip

**Prinsip:** engine kita **hermes**, FE mengikuti **OpenCode**.
Kalau sebuah fitur OpenCode butuh data yang **tidak disediakan hermes**,
fitur itu **di-skip dan dicatat di sini**. Tidak dikarang, tidak diturunkan
dari data lain, tidak disimpan ulang di sisi aplikasi.

Dokumen ini adalah daftar keputusan, bukan daftar keinginan.

---

## 1. Data yang hermes sediakan (batas atas kita)

Diverifikasi langsung dari gateway `hermes serve` (`127.0.0.1:8642`).

### Sesi — `GET /api/sessions` dan `GET /api/sessions/{id}`
```
id · title · source · user_id · model · started_at · ended_at · end_reason
message_count · tool_call_count · input_tokens · output_tokens
cache_read_tokens · cache_write_tokens · reasoning_tokens
api_call_count · estimated_cost_usd · actual_cost_usd
parent_session_id · archived · pinned · hidden · is_internal_child
has_model_config · has_system_prompt
```

### Pesan — `GET /api/sessions/{id}/messages`
```
id · role · content · timestamp · display_kind · finish_reason
reasoning · reasoning_content · token_count
tool_calls · tool_name · tool_call_id · session_id
```

Itu **satu-satunya** sumber. Apa pun di luar daftar ini = tidak ada.

---

## 2. Fitur OpenCode yang DI-SKIP

| # | Fitur OpenCode | Sumber di OpenCode | Data yang dibutuhkan | Status |
|---|---|---|---|---|
| S1 | **Sources chip** ("3 sources" di bawah jawaban) | `session-ui/src/sources/*` | daftar situs: `url`, `title`, `favicon`, `domain` per turn | ❌ tidak ada |
| S2 | **Sources panel** (daftar rujukan lengkap) | `sources/sources-panel.tsx` | sama seperti S1 | ❌ tidak ada |
| S3 | **User message quotes** (kutip pesan sebelumnya) | `message/user-message-quotes.tsx` | `quotedMessageID` pada pesan | ❌ tidak ada |
| S4 | **Comment card** (komentar pada pesan) | `message/comment-card.tsx` | `comment{ id, body, position }` | ❌ tidak ada |
| S5 | **Turn gallery / media bento** | `media/turn-gallery.tsx` | daftar media hasil turn | ❌ hanya `content` teks |
| S6 | **Rollback / branch percakapan** | `timeline-next/*` | riwayat sebagai pohon | ❌ riwayat linear |
| S7 | **Revert ke checkpoint** | `checkpointing` | id checkpoint per turn | ❌ tidak ada di DB sesi |
| S8 | **Native compaction checkpoint** | `provider checkpoints` | item terenkripsi provider | ❌ hermes memakai ringkasan sendiri |
| S9 | **Diff per pesan** (berkas yang diubah turn ini) | `session-ui/components/session-diff` | daftar berkas + patch per turn | ❌ tidak ada |
| S10 | **Subagent timeline inline** | `timeline-next/tools/*` | relasi anak-induk + status anak | ⚠️ ada `parent_session_id`, **tidak** ada UI alurnya |

### Catatan per item

**S1/S2 — Sources.** Hermes tidak mencatat asal-usul jawaban. Token
`cache_read_tokens` bukan sumber; `tool_calls` mencatat tool, bukan URL yang
dibaca. Menurunkannya dari `tool_calls` = **mengarang** → skip.

**S3/S4 — Quotes & Comments.** Keduanya fitur kolaborasi. `session_id` ada
tetapi tidak ada referensi antar-pesan. Tidak mungkin diturunkan.

**S5 — Gallery.** Lampiran kita simpan sebagai blok `file`/`image` di sesi
aplikasi, tetapi hermes hanya menyimpan `content` teks. Media **tidak**
melewati hermes. Ini sudah kita tangani sendiri (blok file), bukan mengikuti
OpenCode.

**S6/S7 — Rollback.** Hermes menyimpan riwayat linear di `state.db`. Tidak ada
pohon percabangan. `/undo` kita memakai undo lokal aplikasi, bukan rollback engine.

**S9 — Diff per pesan.** Hermes tidak mencatat perubahan berkas per turn.
Kita punya `snapshots` untuk diff, tetapi bukan bagian dari data sesi.

**S10 — Subagent.** `parent_session_id` ada, tetapi tidak ada event alur
(anak mulai/selesai) dalam pesan. Bisa ditampilkan sebagai daftar, bukan
timeline inline.

---

## 3. Fitur OpenCode yang BISA (tidak butuh data baru)

Semua ini murni UI — **wajib dikerjakan** sesuai `DESIGN.md`,
`LAYOUT.md`, `COMPONENTS.md`.

| # | Fitur | Alasan bisa |
|---|---|---|
| B1 | Pill composer ber-elevation (32px / 44px sentuh) | visual |
| B2 | Tombol & tombol ikon ukuran sumber (24/28/32, 20/24/28) | angka CSS |
| B3 | Tombol tutup sebagai anak header | struktur |
| B4 | `text-shimmer` untuk status "sedang berpikir" | animasi |
| B5 | `progress-circle` untuk indikator konteks | ada `token_count` |
| B6 | Menu item 28px, panel 160px, radius 6px | angka CSS |
| B7 | Badge 16px, avatar 20/28, tooltip 11px | angka CSS |
| B8 | Daftar sesi berlapis: judul + waktu + model | `title`, `last_active`, `model` |
| B9 | Pin / arsip sesi di sidebar | `pinned`, `archived` |
| B10 | Angka biaya & token per sesi | `estimated_cost_usd`, `*_tokens` |
| B11 | Tool card dari `tool_calls` + `tool_name` | tersedia |
| B12 | Blok "proses berpikir" dari `reasoning` | tersedia |
| B13 | Keybind display di menu/UI | visual |
| B14 | Truncated text + tooltip | visual |
| B15 | Tabel, blok kode, tombol salin (sudah jalan) | `marked` + komponen |

---

## 4. Fitur yang PARSIAL (ada datanya, terbatas)

| # | Fitur | Batasan nyata |
|---|---|---|
| P1 | Token per-turn | `token_count` per pesan ada, tetapi `input/output` hanya **kumulatif** per sesi. Indikator konteks harus dihitung dari isi pesan (sudah dilakukan) |
| P2 | Subagent | bisa **didaftar** (`parent_session_id`), tidak bisa **timeline inline** |
| P3 | Biaya | `estimated_cost_usd` per sesi, bukan per turn |
| P4 | Status sesi | `end_reason` ada, tetapi tidak ada status "berjalan sekarang" — harus diturunkan dari `ended_at === null` |

---

## 5. Aturan tetap

1. **Tidak mengarang data.** Fitur di §2 tidak boleh dibangun dari data lain.
2. **Tidak menyimpan ulang di aplikasi.** Kalau hermes tidak punya, kita tidak
   membuat salinan sendiri "supaya UI-nya lengkap".
3. **Bila hermes menambah field baru**, item di §2 boleh ditinjau ulang —
   catat di sini sebagai perubahan, bukan langsung dikerjakan.
4. **Bila ragu**, uji dengan `curl` ke gateway dulu (`GET /api/sessions/{id}/messages`),
   jangan menebak dari dokumentasi.

---

## 6. Ringkasan

```
Data hermes (sesi):   26 field
Data hermes (pesan):  12 field
Fitur OpenCode di-skip : 10
Fitur bisa dikerjakan  : 15
Fitur parsial          : 4
```

Yang di-skip **bukan** karena malas atau sulit — datanya memang tidak ada di
engine. Yang bisa, dikerjakan sesuai kiblat.
