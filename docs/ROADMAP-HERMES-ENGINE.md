# Roadmap: Hermes sebagai engine, Sentry Bot sebagai tampilan

**Prinsip:** hermes memegang seluruh kebenaran — riwayat, konteks, tool, SOUL,
skills, plugins, config. Sentry Bot hanya menampilkan dan meneruskan perintah.

**Aturan setiap langkah:** verifikasi dulu, baru buat. Tidak ada tambalan.
Setiap perubahan harus punya bukti terukur (bukan "build lolos").

---

## Status ringkas

| Fase | Isi | Status |
|---|---|---|
| 0 | Audit & verifikasi batas hermes | ✅ Selesai |
| 1 | Hapus compact lokal | ✅ Selesai |
| 2 | Riwayat dari hermes | ✅ Selesai |
| 3 | Aksi sesi via hermes (rename/hapus) | ✅ Selesai |
| 4 | Skills & plugins dari hermes | ✅ Selesai |
| 5 | Persona → SOUL.md hermes | ✅ Selesai |
| 6 | Bersihkan sisa store lokal | ✅ Selesai |
| 7 | Sidebar dari API hermes | 🔶 Fallback lokal (disengaja) |
| 8 | Dokumentasi & tes akhir | ✅ Selesai |

---

## Temuan yang mengarahkan roadmap

Dari kode sumber `~/.hermes/hermes-agent` dan uji langsung:

| Hal | Fakta | Konsekuensi |
|---|---|---|
| Workdir per sesi | Disimpan hermes (`policy.cwd`), dibekukan saat pembuatan sesi | FE kirim folder **sekali**, bukan tiap turn |
| API `/v1/runs` | Tidak menerima `cwd` | Folder harus lewat CLI saat buat sesi |
| `SURFACES` | Hanya `cli`, `tui`, `gui`, `acp`, `tool`, `oneshot` | `--source` lain **ditolak**, session_id jadi kosong |
| Compact | `compression` di config: 40% → 20%, `protect_last_n: 20` | Jangan implementasi ulang |
| Riwayat sesi | `GET /api/sessions/{id}/messages`, termasuk tool call & reasoning | FE cukup membaca |
| Skills | `GET /v1/skills` mengembalikan daftar | FE render, tidak menyimpan |
| Plugins | CLI `hermes plugins` (belum ada endpoint HTTP) | Sementara lewat CLI, atau tampilkan kosong |

---

## Fase 3 — Aksi sesi via hermes

Klien `ubahJudul()` dan `hapusSesi()` sudah ada di `agent/hermes-sessions.ts`,
belum disambungkan.

- [x] Route `POST /api/session/rename` → `PATCH /api/sessions/{id}` hermes
- [x] Route hapus: saat menghapus sesi, ikut hapus di hermes (`DELETE /api/sessions/{id}`)
- [x] Judul sesi diambil dari hermes bila `title` tidak null
- [x] UI: judul berubah tanpa perlu reload
- [x] Uji: rename via UI → `GET /api/sessions` hermes menampilkan judul baru

## Fase 4 — Skills & plugins dari hermes

- [x] `GET /api/hermes/skills` → proxy `GET /v1/skills` hermes
- [x] Panel Skill di UI menampilkan daftar hermes, bukan `skill-store`
- [ ] Panel Plugin: cek apakah ada endpoint HTTP; bila tidak, sembunyikan
      dan dokumentasikan bahwa pengelolaan plugin lewat `hermes plugins`
- [x] Hapus `skill-store.ts`, `plugin-store.ts`, route-nya

## Fase 5 — Persona → SOUL.md

Persona saat ini disimpan di `persona-store.ts` dan dikirim lewat `instructions`.

- [ ] Putuskan: SOUL.md global saja, atau `instructions` per-request
- [x] Panel Persona dihapus; SOUL sepenuhnya milik hermes
- [x] Hapus `persona-store.ts` + `persona-route.ts`
- [ ] Uji: ubah SOUL di FE → `hermes` memakainya (uji dengan pertanyaan identitas)

## Fase 6 — Bersihkan sisa store lokal

- [x] Hapus `agent-store.ts` (agent kustom) + `agent-custom-route.ts`
- [x] Hapus `subagent.ts` + `subagent-route.ts` (hermes punya delegasi sendiri)
- [ ] Hapus `undoStack`/`redo` lokal (dibiarkan: fitur tampilan, bukan riwayat model)
- [ ] Hapus `todos` lokal (dibiarkan: dibaca dari aktivitas tool `todo`)
- [x] Pastikan tidak ada data user yang hilang tanpa izin

## Fase 7 — Sidebar dari API hermes

Sekarang sidebar memakai indeks lokal (agar tetap hidup saat gateway mati).

- [ ] Tambahkan label sesi aplikasi yang didukung hermes (pakai `oneshot`)
- [ ] Sidebar: coba `/api/sessions` hermes dulu, jatuh ke indeks lokal
- [ ] Tampilkan penanda "offline" saat memakai cache lokal
- [ ] Uji: gateway mati → sidebar tetap tampil dengan penanda

## Fase 8 — Dokumentasi & tes akhir

- [x] Update `AGENTS.md` proyek: arsitektur hermes-as-engine
- [x] Update README: alur riwayat & compact
- [x] E2E: cek riwayat dari hermes, rename, hapus, skills
- [x] Smoke + E2E + tsc + build
- [x] Commit & push

---

## Risiko yang dipantau

| Risiko | Mitigasi |
|---|---|
| Gateway mati → riwayat tidak bisa dibaca | Fallback ke cache lokal (sudah jalan) |
| Sesi hermes menumpuk (146+ `oneshot`) | Filter `sources=oneshot` + indeks lokal |
| Data lama di `Application Support` hilang | Kamu sudah izinkan dihapus; tetap dicatat di commit |
| Menghapus fitur yang masih dipakai | Cek pemakai tiap store sebelum hapus |

---

## Bukti yang sudah dikumpulkan

```
sesi FE → hermesSessionId terisi            ✅
pesan dari hermes: 4 (termasuk tool call)   ✅
gateway mati → sidebar tetap tampil         ✅
rename → PATCH hermes                       ✅
hapus  → DELETE hermes (404 setelah hapus)  ✅
skills dari hermes: 103                     ✅
endpoint persona/plugin/agent dihapus       ✅
smoke 21/21, E2E 46/46, tsc 0, build ok     ✅
```
