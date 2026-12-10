# LAYOUT.md — Struktur layout OpenCode

Kiblat: [sst/opencode](https://github.com/sst/opencode), branch `dev`.
Dokumen ini mencatat **struktur** (bukan warna/ukuran komponen — itu di
[DESIGN.md](./DESIGN.md)).

Tujuan: supaya setiap kali menyusun tata letak di Sentry Bot, kita punya
rujukan konkret — bukan menebak dari tangkapan layar.

Sumber:

| Berkas | Isi |
|---|---|
| `packages/app/src/app.tsx` | kerangka aplikasi & provider |
| `packages/app/src/shell/titlebar/titlebar.css` | bilah judul, tab vertikal |
| `packages/app/src/shell/navigation/navigation.css` | daftar sesi di sidebar |
| `packages/app/src/shell/navigation/model.ts` | model baris sesi (`LANES`, `ROW_ITEMS`) |
| `packages/app/src/session/composer/composer-lane.css` | lintasan pill composer |
| `packages/app/src/session/session-identity-header.css` | header identitas sesi |
| `packages/session-ui/src/timeline-next/timeline-next.css` | linimasa percakapan |
| `packages/app/src/shell/mobile-drawer.css` | drawer di layar kecil |

---

## 1. Tingkat makro — kerangka aplikasi

OpenCode **tidak memakai susunan "sidebar kiri + header atas"**. Yang dipakai:

```
┌──────────────────────────────────────────────────────────────┐
│  titlebar (tarikan jendela + kontrol tab)                    │
├───────────────────────┬──────────────────────────────────────┤
│  vertical-tabs-sidebar│  area konten                         │
│  (daftar sesi)        │  ┌────────────────────────────────┐  │
│  · New session        │  │ session-identity-header        │  │
│  · sesi berjalan      │  ├────────────────────────────────┤  │
│  · sesi lain          │  │ timeline (virtual, scroll)     │  │
│                       │  │                                │  │
│                       │  ├────────────────────────────────┤  │
│                       │  │ composer dock (menempel bawah) │  │
│                       │  └────────────────────────────────┘  │
└───────────────────────┴──────────────────────────────────────┘
```

Poin penting yang berbeda dari aplikasi kita:

1. **Daftar sesi adalah "tab vertikal"**, bukan sidebar menu. Tiap baris adalah
   tab yang punya aksi sendiri (tutup, pin, arsip).
2. **Bilah judul menyatu** dengan daftar tab; tidak ada header terpisah di atas
   konten.
3. **Composer menempel di dasar area konten**, di atasnya linimasa yang
   menggulir. Composer **bukan** bagian dari linimasa.
4. **Tidak ada bilah status** di dasar jendela. Status adalah bagian dari baris
   sesi (`status` = tanda di kolom waktu).

---

## 2. Daftar sesi (navigation)

Baris sesi adalah **struktur berlapis yang bisa diatur pengguna**. Model datanya:

```ts
ROW_ITEMS = ["title", "time", "projectName", "branch", "worktree", "server", "subagents"]
LANES     = ["line1", "line2", "line3", "hidden"]
```

Layout bawaan:

```ts
DEFAULT_ROW_LAYOUT = {
  line1: ["title", "time"],                    // judul + waktu
  line2: ["projectName", "worktree", "branch"], // konteks kerja
  line3: ["server"],                            // server (baris sendiri)
  hidden: ["subagents"],
}
```

Aturan:

- `title` **wajib ada**; `status` bukan item, melainkan tanda di kolom waktu.
- Item punya bentuk: `icon` (ikon saja), `name` (ikon + nama), `text` (nama saja).
- **Di bawah 200px**, branch/worktree/server **selalu** tampil sebagai ikon.
- Baris arsip: `opacity: 0.5`, kembali 1 saat hover/fokus/terpilih.
- Pemisah "sesi berjalan" memakai **satu garis 1px** (`border-muted`), posisi
  absolut selebar sidebar.

> Pelajaran untuk kita: baris sesi bukan sekadar "judul + tombol hapus".
> Ia punya judul, waktu, konteks kerja, status, dan aksi — dengan bentuk yang
> menyesuaikan lebar.

---

## 3. Linimasa (timeline)

```
display: flex; flex-direction: column;
gap: 12px;
margin-top: var(--timeline-gap-s);
padding: 8px 12px;
```

Ciri:

- **Virtual** — hanya baris yang terlihat yang dirender.
- Tiap baris punya **rail kiri** (`inset-inline-start: 2px`) untuk penanda
  urutan/tool.
- Blok tool menggantung di rail (`padding-inline-start: 14px`).
- Jarak antar kelompok memakai token `--timeline-gap-s` / `--timeline-gap-m`,
  bukan angka bebas.
- Ada **status-line** di dasar linimasa (`height: 32px`) — ini pengganti
  "sedang berpikir…" milik kita.

---

## 4. Composer lane (pill)

Sebelum/sesudah kotak ketik, OpenCode punya **lintasan pill** (chip kontrol):

```css
[data-composer-pill] {
  display: flex; align-items: center;
  gap: 8px;
  height: 32px;              /* sentuh: min-height 44px */
  padding-inline: 10px;
  border: 0.5px solid transparent;   /* hairline dari elevation, bukan border kedua */
  border-radius: 8px;
  background: var(--v2-background-bg-base);
  box-shadow: var(--v2-elevation-raised);
  font-size: 13px; font-weight: 440;
  white-space: nowrap;
}
```

Aturan:

- Pill **mengambang** di atas latar, dengan elevation — bukan deretan tombol polos.
- `[data-expanded]` (popover terbuka) → pill naik ke layer popover.
- Di perangkat sentuh, tinggi minimum **44px**.
- Jalur belakang linimasa menyediakan ruang setinggi pill ini; keduanya harus
  diubah bersamaan.

> Bandingkan dengan kita: `103 skill  Build  deepseek-flash  ~med` dideret polos
> tanpa wadah. Di OpenCode tiap kontrol adalah pill ber-elevation yang jelas
> batasnya.

---

## 5. Composer dock

```
form.rounded-xl.bg-base            ← satu kartu
 ├─ editor (textarea, tanpa border)
 └─ footer h-11 (44px) px-2
      ├─ controls (kiri, scroll horizontal)
      └─ actions  (kanan, tombol kirim)
```

- Dock **menempel di dasar**, bukan ikut menggulir bersama linimasa.
- Lebar mengikuti `--container-session: 744px`.
- Tinggi dock berubah saat editor tumbuh; linimasa diberi `--session-timeline-inset`
  agar tidak tertutup.

---

## 6. Header identitas sesi

```
padding-inline-end: 30px;   ← ruang untuk aksi di kanan
gap: 2px;
```

- Isinya: judul sesi + metadata (model, branch) dalam bentuk ringkas.
- Aksi (menu, tutup) menempel kanan dengan `inset-inline-end` dari token shell
  (`--shell-inline-inset`), **bukan angka tetap**.
- Garis bawah 1px dibuat dari skala hairline, bukan `border` biasa.

---

## 7. Layar kecil (mobile)

- Sidebar berubah menjadi **drawer** (`mobile-drawer.css`).
- Daftar tab tetap ter-mount di drawer meski tertutup (agar pintasan tab dan
  metadata tetap hidup).
- Drawer panel: tinggi mengikuti konten, `gap: 8px`, `margin-block-start: 8px`.
- Pill naik ke **44px** agar mudah disentuh.

---

## 8. Perbandingan dengan Sentry Bot

| Aspek | OpenCode | Sentry Bot (sekarang) | Selisih |
|---|---|---|---|
| Daftar sesi | tab vertikal berlapis (judul, waktu, konteks, status) | sidebar judul + tombol hapus | **beda struktur** |
| Judul jendela | menyatu dengan tab | header terpisah | beda |
| Composer | menempel dasar, satu kartu | menempel dasar, satu kartu | ✅ sudah sama |
| Kontrol composer | pill ber-elevation 32px | deret tombol ghost polos | **beda** |
| Linimasa | virtual + rail + status-line | daftar artikel | beda |
| Bilah status | tidak ada (status di baris) | ada, di dasar jendela | **beda** |
| Panel samping | drawer/overlay | sheet kanan | mirip |

---

## 9. Yang perlu diputuskan sebelum mengubah layout

Tiga hal ini **mengubah struktur**, bukan kosmetik. Butuh persetujuan dulu:

1. **Sidebar → tab vertikal.** Apakah daftar chat kita perlu metadata
   (waktu, folder, status) seperti OpenCode, atau cukup judul?
2. **Bilah status.** Hapus dari dasar jendela dan pindahkan indikator ke dalam
   baris sesi/header? (Sekarang masih ada di dasar.)
3. **Kontrol composer sebagai pill.** Mengganti deret tombol ghost dengan pill
   ber-elevation 32px.

Tanpa keputusan di atas, layout kita akan tetap "mirip tapi tidak sama" —
kondisi yang selama ini memicu koreksi berulang.
