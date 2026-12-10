# DESIGN.md — Kiblat desain Sentry Bot

**Kiblat tunggal: [sst/opencode](https://github.com/sst/opencode).** Tidak ada kiblat kedua.

Dokumen ini **bukan** rangkuman "gaya OpenCode". Isinya angka dan struktur yang
diambil langsung dari berkas sumber, supaya setiap keputusan UI di proyek ini
bisa dibandingkan, bukan ditafsirkan.

Sumber (branch `dev` saat dokumen ini dibuat):

| Berkas sumber | Dipakai untuk |
|---|---|
| `packages/ui/src/styles/tokens/colors.css` | palet mentah (grey, alpha, warna) |
| `packages/ui/src/styles/tokens/theme.css` | token semantik (background, text, border, state) |
| `packages/ui/src/styles/tailwind/index.css` | spacing, radius, tipografi, container |
| `packages/ui/src/actions/button/button.css` | tombol |
| `packages/ui/src/actions/submit.css` | tombol kirim |
| `packages/ui/src/actions/icon-button/icon-button.css` | tombol ikon |
| `packages/ui/src/overlays/dialog/dialog.css` + `dialog.tsx` | panel/dialog & tombol tutup |
| `packages/app/src/composer/editor/editor.tsx` | struktur composer |
| `packages/ui/src/context/marked-parser.tsx` | parser markdown (`marked`) |

---

## 1. Prinsip

1. **Angka diambil, bukan dikira.** Setiap ukuran di UI harus bisa ditelusuri ke
   berkas sumber di atas.
2. **CSS dipakai apa adanya.** Tidak ada penyesuaian "biar cocok" tanpa
   persetujuan (lihat §8).
3. **Struktur mengikuti sumber.** Elemen yang di OpenCode berada di dalam alur
   (header, footer), di sini juga di dalam alur — bukan `absolute`.
4. **Satu kiblat.** Tidak boleh menambah lapisan penilai lain (heuristik, persona,
   ambang performa) sebagai pengganti perbandingan dengan sumber.

---

## 2. Skala dasar

| Token | Nilai | Catatan |
|---|---|---|
| Spacing unit | `0.25rem` (4px) | semua jarak kelipatan ini |
| Radius `xs` | `0.125rem` (2px) | |
| Radius `sm` | `0.25rem` (4px) | tombol ikon kecil |
| Radius `md` | `0.375rem` (6px) | tombol biasa |
| Radius `lg` | `0.5rem` (8px) | |
| Radius `xl` | `0.625rem` (10px) | kartu composer |

Breakpoint: `sm 40rem` · `md 48rem` · `lg 64rem` · `xl 80rem` · `2xl 96rem`

Lebar composer: **`--container-session: 744px`** (gutter 12px → kanvas 720px).
Ini yang membuat tepi composer sejajar dengan timeline.

---

## 3. Tipografi

| Peran | Ukuran | Line-height | Weight |
|---|---|---|---|
| Judul dialog/panel | `15px` | `20px` | `530` |
| Judul header kecil | `13px` | `16px` | `530` |
| Teks isi | `13px` | `20px` | `440`–`450` |
| Deskripsi/muted | `13px` | `16px` | `440` |
| Tombol | `13px` | `20px` | `530` |
| Composer (input) | `13px` | `20px` | `440` |

Letter-spacing: judul dialog `-0.13px`, judul kecil & tombol `-0.04px`.
Angka memakai `font-variant-numeric: tabular-nums`.

> Catatan penting: hampir seluruh UI memakai **13px**, bukan 14px/16px.
> Ini penyebab tampilan kita terasa "lebih besar dan longgar" dari sumbernya.

---

## 4. Warna (token semantik)

Jangan pakai palet mentah langsung; pakai token semantik di `theme.css`.

**Latar**
```
--v2-background-bg-base         grey-50 (light) / grey-1100 (dark)
--v2-background-bg-deep         grey-100
--v2-background-bg-layer-01..04 grey-100 → grey-400
--v2-background-bg-contrast     grey-1000
```

**Teks**
```
--v2-text-text-base     grey-1100
--v2-text-text-muted    grey-700
--v2-text-text-faint    grey-600
--v2-text-text-inverse  grey-50
```

**Ikon**
```
--v2-icon-icon-base   grey-800
--v2-icon-icon-muted  grey-600
--v2-icon-icon-faint  grey-500
```

**Border**
```
--v2-border-border-muted   alpha-dark-8
--v2-border-border-base    alpha-dark-10
--v2-border-border-strong  alpha-dark-20
--v2-border-border-focus   blue-500
```

**Overlay (hover/pressed)**
```
--v2-overlay-simple-overlay-hover    alpha-dark-4
--v2-overlay-simple-overlay-pressed  alpha-dark-8
```

**State**
```
success: bg green-100 · fg green-800 · border green-300
warning: bg yellow-100 · fg yellow-800 · border yellow-300
danger:  bg red-100   · fg red-800   · border red-300
```

---

## 5. Komponen

### 5.1 Tombol (`button.css`)

Basis:
```
display: inline-flex; align-items: center; justify-content: center;
gap: 6px; border-radius: 6px;
font-size: 13px; line-height: 20px; font-weight: 530;
letter-spacing: -0.04px; font-variant-numeric: tabular-nums;
```

| Ukuran | Tinggi | Padding horizontal | Radius |
|---|---|---|---|
| `small` | **24px** | 9px | 4px |
| `normal` | **28px** | 11px | 6px |
| `large` | **32px** | 15px | 6px |

Varian yang dipakai di proyek ini:

| Varian | Latar | Teks |
|---|---|---|
| `neutral` | `bg-button-neutral` + shadow | `text-base` |
| `ghost-faint` | transparan | `text-faint`; hover `overlay-hover` |
| `submit` | gradien highlight + `bg-icon-button-contrast` | `text-contrast`, `text-shadow 0 0.5px 0.5px rgba(0,0,0,.3)` |
| `danger` | `bg-button-neutral` | `state-fg-danger` |

**Penting:** varian ghost **tidak punya border**. Jangan menambahkan
`border` transparan pada basis.

### 5.2 Tombol ikon (`icon-button.css`)

```
display: inline-flex; align-items: center; justify-content: center;
padding: 0; border-radius: 6px; cursor: default;
```

| Ukuran | Lebar × Tinggi | Radius |
|---|---|---|
| `small` | **20 × 20** | 4px |
| `normal` | **24 × 24** | 6px |
| `large` | 28 × 28 | 6px |

Dipakai untuk: tombol salin blok kode, tombol salin pesan, tombol tutup panel.

### 5.3 Panel / Dialog (`dialog.css` + `dialog.tsx`)

**Struktur tombol tutup — ini yang paling sering salah:**

```tsx
<div data-slot="dialog-header">
  <div data-slot="dialog-title-group"> …judul… </div>
  <CloseButton data-slot="dialog-close-button" aria-label="Close" />
</div>
```

Tombol tutup adalah **anak header**, bukan elemen `absolute`. Dilarang
memakai `position: absolute` untuk tombol yang di sumbernya bagian dari alur.

Header:
```
display: flex; flex-direction: row; align-items: flex-start;
width: 100%; gap: 0; padding: 16px; flex-shrink: 0;
```

Judul (`dialog-header-title`): `flex: 1; min-width: 0` — inilah yang membuat
teks panjang terpotong (`truncate`) alih-alih meluber.

### 5.4 Composer (`editor.tsx`)

```
form.rounded-xl.bg-base.shadow-raised
  ├─ area mengetik (textarea tanpa border sendiri, 13px/20)
  └─ footer h-11 (44px) px-2
       ├─ controls: flex, gap-0.5, overflow-x-auto, no-scrollbar
       └─ actions:  flex shrink-0 (tombol kirim)
```

Aturan:
- Satu kartu menyatu. Bukan kotak input berbingkai + baris kontrol terpisah.
- Kontrol memakai `ghost-faint`, **tanpa border**.
- Bila kontrol tidak muat: **scroll horizontal**, bukan turun baris.
- Placeholder: `13px`, warna `text-faint`, di atas area ketik.
- Mode shell: area kontrol disembunyikan (`aria-hidden` + `inert`).

### 5.5 Markdown (`marked-parser.tsx`)

Parser: **`marked`**, bukan parser buatan sendiri. Token dipetakan ke elemen.

Aturan render:
- Blok kode: `pre` + tombol salin `icon-button small` di dalam blok.
- Tautan eksternal: `target="_blank" rel="noopener noreferrer"`.
- Tautan fragmen (`#...`) tetap di halaman.
- Tabel: dibungkus wadah `overflow-x` (bukan membuat lebar halaman melebar).

---

## 6. Definisi "selesai" untuk perubahan UI

Semua harus benar. Satu gagal = **belum selesai**, dilarang melapor selesai.

1. Struktur sebanding dengan sumber (induk–anak, bukan `absolute`).
2. Angka elemen = angka §2–§5, **diukur**, bukan dikira.
3. Tumpang tindih elemen interaktif = **0** (diukur).
4. Tidak ada teks/path terpotong tak sengaja atau meluber.
5. Console error = 0.
6. Sudah **dilihat** (screenshot), bukan hanya membaca kode.

---

## 7. Larangan

1. Menulis komponen UI dari ingatan/pemahaman tampilan.
2. Memakai `absolute` untuk tombol yang di sumbernya bagian dari alur.
3. Mengubah komponen dasar bersama (`button`, `sheet`, `dialog`, `sidebar`)
   untuk memperbaiki satu kasus.
4. Menambah lapisan penilai lain sebagai pengganti perbandingan dengan sumber.
5. Melapor selesai hanya karena `tsc`/build lolos.
6. Mengulang perbaikan yang sama dua kali tanpa menyebut apa yang salah pada
   percobaan sebelumnya.
7. Menyentuh lebih dari satu modul UI dalam satu sesi kerja.

---

## 8. Penyimpangan

Bila angka sumber tidak cocok dengan konteks kita (tema, ukuran layar desktop,
keterbatasan engine), penyimpangan **wajib disebut lebih dulu** beserta alasan
— sebelum kode ditulis, bukan sesudahnya.

Tanpa persetujuan, **gunakan angka sumber**.
