# COMPONENTS.md — Daftar komponen OpenCode

Kiblat: [sst/opencode](https://github.com/sst/opencode), branch `dev`.
Dokumen ini mendaftar **komponen yang bisa dipakai ulang** beserta ukurannya,
supaya Sentry Bot tidak menulis komponen baru yang sebenarnya sudah ada.

Angka di sini berasal dari CSS masing-masing komponen. Untuk token
(warna, tipografi, spacing) lihat [DESIGN.md](./DESIGN.md). Untuk tata letak
lihat [LAYOUT.md](./LAYOUT.md).

Lokasi: `packages/ui/src/`

---

## Ringkasan

| Kelompok | Komponen | Dipakai di Sentry Bot? |
|---|---|---|
| Actions | button, icon-button, split-button, submit | ✅ sebagian |
| Data display | badge, avatar, project-avatar, keybind, diff-changes, accordion | sebagian |
| Feedback | spinner, loader, progress, progress-circle, activity-ring, toast | sebagian |
| Forms | text-input, textarea, select, checkbox, radio, switch, field, search-list, typeahead, inline-input | sebagian |
| Navigation | menu, tabs, segmented-control | sebagian |
| Overlays | dialog, tooltip | ✅ sebagian |
| Typography | slash, text-shimmer, wordmark | ❌ |
| Layout | divider | ❌ |
| Components | card, collapsible, list, truncated-text, text-reveal, context-menu, hover-card, popover, scroll-view, resize-handle, file-icon, app-icon, provider-icon, logo, sticky-accordion-header, dock-surface, document-surface, preview-controls, image-preview, error-details, animated-number, rolling-number, typewriter, spinner-frames, progress, motion-spring | sebagian |
| Hooks | create-auto-scroll, use-filtered-list | ❌ |
| Context | dialog, overlay-focus, focus-rescue, marked-base, marked-parser, highlight-theme | ✅ marked-parser |

---

## 1. Actions

### Button — `actions/button/`
```
inline-flex · center · gap 6px · radius 6px
font 13px/20 · weight 530 · tracking -0.04px · tabular-nums
```
| size | tinggi | padding | radius |
|---|---|---|---|
| small | 24px | 9px | 4px |
| normal | 28px | 11px | 6px |
| large | 32px | 15px | 6px |

Varian: `neutral`, `danger`, `warning`, `outline`, `contrast`, `submit`,
`ghost`, `ghost-muted`, `ghost-faint`, `ghost-danger`, `loading`.
Opsi `flush: start | end` untuk tombol tanpa outline yang menempel tepi kontainer.

### IconButton — `actions/icon-button/`
| size | ukuran | radius |
|---|---|---|
| small | 20×20 | 4px |
| normal | 24×24 | 6px |
| large | 28×28 | 6px |

Varian sama dengan Button. Dipakai: tombol salin, tombol tutup, aksi baris.

### SplitButton — `actions/split-button/`
Tombol dengan aksi utama + panah menu. Untuk kasus "kirim" + "pilihan kirim".

### Submit — `actions/submit.css`
Gaya khusus tombol kirim composer: gradien highlight + `text-shadow`.

---

## 2. Data display

| Komponen | Ukuran penting |
|---|---|
| **Badge** | tinggi **16px** (padding 0 4px, radius 2px, font 11px); varian besar: 18px, padding 0 6px, radius 2px, font small |
| **Avatar** | 28×28 (font 11px) atau 20×20; radius dari `--avatar-radius` |
| **ProjectAvatar** | avatar proyek; bentuk `icon / name / text`, ikon saat lebar < 200px |
| **Keybind** | penampil pintasan (mis. `⌘ ↵`) — dipakai di menu & composer |
| **DiffChanges** | `+n / −n` untuk perubahan berkas |
| **Accordion** | bagian yang bisa dibuka-tutup |

---

## 3. Feedback

| Komponen | Catatan |
|---|---|
| **Spinner** | ukuran via `--spinner-width` (default **18px**) |
| **Loader** | animasi memuat |
| **Progress** | bilah progres |
| **ProgressCircle** | cincin progres — **pola ini yang dipakai indikator konteks** |
| **ActivityRing** | cincin aktivitas |
| **Toast** | `max-width: min(320px, 100vw−64px)`, padding 12px, radius 8px, gap 12px |

---

## 4. Forms

| Komponen | Ukuran penting |
|---|---|
| **TextInput** | tinggi **28px** (small 24, large 32), radius 6px, padding-inline 0 8px, gap 8px |
| **Textarea** | min-height **80px**, padding 8px, radius 6px, font **13px**, line-height 1.35 |
| **Select** | min-width **160px**, max-width 23rem, radius 6px, padding-inline 0 6px |
| **Checkbox** | kotak **16×16**, padding 2px, gap 12px; varian `compact` |
| **Radio / Switch** | standar form |
| **Field** | label + kontrol + pesan galat |
| **SearchList** | daftar hasil pencarian dengan navigasi keyboard |
| **Typeahead** | saran saat mengetik |
| **InlineInput** | input di dalam baris (mis. rename di tempat) |

> Catatan untuk kita: `Textarea` di OpenCode memakai **13px / line-height 1.35**,
> bukan 14px. Ini yang membuat composer terasa lebih rapat.

---

## 5. Navigation

| Komponen | Ukuran penting |
|---|---|
| **Menu** | padding 2px, min-width **160px**, radius 6px; item tinggi **28px**, padding 0 12px, radius 4px, gap 8px |
| **Tabs** | `--tabs-bar-height: 48px`; varian compact: pill **24px**, padding-x 4px |
| **SegmentedControl** | pilihan bergaya segmen (pengganti deretan tombol) |
| **tab-state-indicator** | penanda status pada tab |

---

## 6. Overlays

### Dialog — `overlays/dialog/`
```
[data-slot="dialog-header"] {
  display: flex; flex-direction: row; align-items: flex-start;
  width: 100%; gap: 0; padding: 16px; flex-shrink: 0;
}
```
Struktur wajib:
```tsx
<div data-slot="dialog-header">
  <div data-slot="dialog-title-group">…judul + deskripsi…</div>
  <CloseButton data-slot="dialog-close-button" />
</div>
```
Judul: `flex: 1; min-width: 0`, 15px/20, weight 530.
Deskripsi: 13px/16, `overflow-wrap: anywhere`.
**Tombol tutup adalah anak header — bukan `absolute`.**

### Tooltip — `overlays/tooltip/`
```
padding 4px 6px · gap 4px · radius 4px · font 11px
max-width 320px
```

---

## 7. Typography

| Komponen | Kegunaan |
|---|---|
| **Slash** | pemisah `/` antar label (mis. breadcrumb) |
| **TextShimmer** | teks berkilau untuk status "sedang berjalan" |
| **Wordmark** | logo teks |

`TextShimmer` relevan untuk indikator "sedang berpikir…" kita — jelas lebih
baik daripada titik berdenyut.

---

## 8. Layout & utilitas

| Komponen | Kegunaan |
|---|---|
| **Divider** | garis pemisah |
| **ScrollView** | wadah gulir dengan scrollbar kustom |
| **ResizeHandle** | pegangan ubah ukuran panel |
| **Card** | wadah berkartu |
| **Collapsible** | bagian yang bisa dilipat |
| **List** | daftar dengan virtualisasi |
| **TruncatedText** | teks dengan ellipsis + tooltip penuh |
| **DockSurface / DocumentSurface** | permukaan dock (composer) dan dokumen |
| **FileIcon / AppIcon / ProviderIcon / Logo** | ikon konteks |
| **ErrorDetails** | tampilan galat detail |
| **AnimatedNumber / RollingNumber** | angka beranimasi |
| **PreviewControls / ImagePreview / DiagramPreview** | pratinjau |
| **ContextMenu / HoverCard / Popover** | overlay ringan |
| **StickyAccordionHeader** | header akordeon yang menempel |

---

## 9. Hooks & context

| Nama | Kegunaan |
|---|---|
| `create-auto-scroll` | gulir otomatis ke bawah saat konten tumbuh (perilaku chat) |
| `use-filtered-list` | filter + navigasi keyboard untuk daftar |
| `context/dialog` | pengelola dialog global |
| `context/overlay-focus` | jebakan fokus pada overlay |
| `context/focus-rescue` | memulihkan fokus setelah overlay tutup |
| `context/marked-base` / `marked-parser` | parser markdown (**wajib dipakai**) |
| `context/highlight-theme` | tema sintaks kode |

---

## 10. Komponen yang wajib dipakai, bukan ditulis ulang

Tiga ini sumber bug berulang di proyek kita:

| Kita sekarang | Ganti dengan | Alasan |
|---|---|---|
| tombol dengan border 0.55px di semua varian | `actions/button` | ghost di sumber **tanpa border** |
| tombol tutup `absolute` di pojok panel | `overlays/dialog` | tutup = anak header |
| parser markdown regex buatan sendiri | `context/marked-parser` | `marked` sudah menangani semua kasus |

---

## 11. Peta ke proyek kita

| Kebutuhan Sentry Bot | Komponen OpenCode |
|---|---|
| tombol kirim | `actions/submit` + `button` size normal |
| tombol lampirkan | `icon-button` small |
| tombol salin | `icon-button` small (20×20) |
| tombol tutup panel | `dialog-header` + `close-button` |
| pilih model / mode / thinking | `forms/select` atau `navigation/menu` |
| daftar skill | `forms/search-list` + `typeahead` |
| indikator konteks | `feedback/progress-circle` |
| status "sedang berpikir" | `typography/text-shimmer` |
| toast simpan | `feedback/toast` |
| panel samping | `overlays/dialog` (sheet) |
| render jawaban model | `context/marked-parser` |
| teks terpotong + tooltip | `components/truncated-text` |
| pintasan keyboard di UI | `data-display/keybind` |

---

## 12. Dilarang

1. Menulis komponen baru untuk kebutuhan yang sudah ada di daftar ini.
2. Mengubah ukuran komponen (§1–§8) tanpa menyebut sebagai penyimpangan.
3. Memakai komponen dasar bersama untuk satu kasus khusus (mis. mengubah
   `button` global demi satu tombol).
