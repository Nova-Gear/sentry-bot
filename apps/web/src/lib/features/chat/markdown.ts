/**
 * Parser markdown ringan untuk teks jawaban model.
 *
 * Sebelumnya teks dirender `<p>{text}</p>` sehingga `**tebal**`, daftar `- item`,
 * dan `` `kode` `` tampil apa adanya sebagai karakter mentah. Model hampir selalu
 * memakai markdown, jadi hasilnya sulit dibaca.
 *
 * Sengaja TIDAK memakai library atau `{@html}`: seluruh hasil berupa struktur data
 * yang dirender Svelte, sehingga isi jawaban model tidak pernah menjadi HTML dan
 * tidak ada risiko injeksi. Cakupan sengaja dibatasi pada sintaks yang memang
 * dipakai model: judul, daftar berbutir/bernomor, tebal, miring, kode inline,
 * tautan, dan garis pemisah.
 */

/** Potongan sebaris: teks biasa atau salah satu gaya. */
export type InlineSpan =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'bold'; readonly text: string }
  | { readonly kind: 'italic'; readonly text: string }
  | { readonly kind: 'code'; readonly text: string }
  | { readonly kind: 'link'; readonly text: string; readonly href: string };

/** Satu butir daftar; `depth` dipakai untuk sub-butir (indentasi). */
export interface ListItem {
  readonly text: string;
  readonly depth: number;
}

/** Satu baris hasil parsing. */
export type Block =
  | { readonly kind: 'paragraph'; readonly spans: readonly InlineSpan[] }
  | { readonly kind: 'heading'; readonly level: 1 | 2 | 3; readonly spans: readonly InlineSpan[] }
  | { readonly kind: 'list'; readonly ordered: boolean; readonly items: readonly ListItem[] }
  | { readonly kind: 'code'; readonly text: string }
  | { readonly kind: 'quote'; readonly spans: readonly InlineSpan[] }
  | { readonly kind: 'rule' };

/**
 * Parse sintaks sebaris.
 *
 * Urutan penting: kode inline diproses lebih dulu agar `**` di dalamnya tidak
 * dianggap tebal. Tanpa ini, contoh kode seperti `` `a**b` `` akan rusak.
 */
export function parseInline(text: string): readonly InlineSpan[] {
  const spans: InlineSpan[] = [];
  let sisa = text;

  /** Pola berurutan: kode, tebal, miring, tautan. */
  const pola: readonly {
    re: RegExp;
    buat: (m: RegExpExecArray) => InlineSpan | null;
  }[] = [
    {
      re: /`([^`]+)`/,
      buat: (m) => ({ kind: 'code', text: m[1] ?? '' }),
    },
    {
      // **tebal** dan __tebal__; isi tidak boleh kosong.
      re: /\*\*(?!\s)([^*]+?)\*\*|__(?!\s)([^_]+?)__/,
      buat: (m) => ({ kind: 'bold', text: (m[1] ?? m[2] ?? '').trim() }),
    },
    {
      // *miring*; hindari menangkap ** atau simbol lain.
      re: /(?<![\w*])\*(?![\s*])([^*]+?)\*(?![\w*])/,
      buat: (m) => ({ kind: 'italic', text: (m[1] ?? '').trim() }),
    },
    {
      // [judul](alamat) — hanya http/https agar tidak bisa `javascript:`.
      re: /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/,
      buat: (m) => ({ kind: 'link', text: m[1] ?? '', href: m[2] ?? '' }),
    },
  ];

  while (sisa.length > 0) {
    let terdekat: { index: number; panjang: number; span: InlineSpan } | null = null;
    for (const p of pola) {
      const m = p.re.exec(sisa);
      if (m === null) continue;
      const span = p.buat(m);
      if (span === null) continue;
      if (terdekat === null || m.index < terdekat.index) {
        terdekat = { index: m.index, panjang: m[0].length, span };
      }
    }
    if (terdekat === null) {
      spans.push({ kind: 'text', text: sisa });
      break;
    }
    if (terdekat.index > 0) {
      spans.push({ kind: 'text', text: sisa.slice(0, terdekat.index) });
    }
    spans.push(terdekat.span);
    sisa = sisa.slice(terdekat.index + terdekat.panjang);
  }
  return spans;
}

/**
 * Rapikan sintaks yang belum lengkap selama streaming.
 *
 * Teks tumbuh per potongan token, sehingga `**bera` atau `` `kod `` sempat
 * dikirim tanpa penutupnya. Tanpa ini, bintang dan backtick mentah tampil
 * sekilas lalu berubah saat penutupnya tiba — itulah kesan "kadang terformat,
 * kadang tidak". Akhiran yang belum lengkap disembunyikan sampai utuh.
 *
 * ```` ``` ```` sengaja TIDAK disembunyikan karena pagar kode bisa multi-baris.
 */
export function rapikanStreaming(text: string): string {
  let hasil = text;
  // Ulangi agar potongan satu penanda tidak menyisakan masalah di penanda lain.
  for (let putaran = 0; putaran < 3; putaran++) {
    const sebelum = hasil;
    hasil = potongPenandaMenggantung(hasil, '**');
    hasil = potongPenandaMenggantung(hasil, '__');
    hasil = potongPenandaMenggantung(hasil, '`');
    if (hasil === sebelum) break;
  }
  return hasil;
}

/**
 * Buang penanda terakhir bila jumlahnya ganjil (belum ditutup).
 *
 * Dipanggil dengan penanda UTUH (`**`, `__`, `` ` ``), bukan karakter tunggal,
 * supaya `__tebal` yang belum ditutup memotong dari awal `__`, bukan dari `_`
 * pertama (yang akan menyisakan satu garis bawah mentah).
 */
function potongPenandaMenggantung(text: string, penanda: string): string {
  const jumlah = text.split(penanda).length - 1;
  if (jumlah % 2 === 0) return text;
  const posisi = text.lastIndexOf(penanda);
  return posisi <= 0 ? text : text.slice(0, posisi);
}

/** Hitung kedalaman sub-butir dari indentasi (2 spasi = 1 tingkat). */
function kedalaman(indentasi: number): number {
  return Math.min(3, Math.floor(indentasi / 2));
}

/**
 * Parse teks jawaban menjadi blok siap render.
 *
 * Blok kode (```) dilindungi lebih dulu supaya isinya tidak ikut diparse:
 * baris `- item` di dalam kode tidak boleh berubah menjadi daftar.
 */
export function parseMarkdown(source: string): readonly Block[] {
  const blocks: Block[] = [];
  const baris = source.replace(/\r\n/g, '\n').split('\n');

  let bufferParagraf: string[] = [];
  let daftar: { ordered: boolean; items: ListItem[] } | null = null;

  const tutupParagraf = (): void => {
    if (bufferParagraf.length === 0) return;
    blocks.push({ kind: 'paragraph', spans: parseInline(bufferParagraf.join('\n')) });
    bufferParagraf = [];
  };
  const tutupDaftar = (): void => {
    if (daftar === null) return;
    blocks.push({ kind: 'list', ordered: daftar.ordered, items: daftar.items });
    daftar = null;
  };

  for (let i = 0; i < baris.length; i++) {
    const raw = baris[i] ?? '';
    const line = raw.trimEnd();

    // ── blok kode berpagar ```
    if (line.trimStart().startsWith('```')) {
      tutupParagraf();
      tutupDaftar();
      const isi: string[] = [];
      i++;
      while (i < baris.length && !(baris[i] ?? '').trimStart().startsWith('```')) {
        isi.push(baris[i] ?? '');
        i++;
      }
      blocks.push({ kind: 'code', text: isi.join('\n') });
      continue;
    }

    // ── baris kosong menutup blok berjalan
    if (line.trim().length === 0) {
      tutupParagraf();
      tutupDaftar();
      continue;
    }

    // ── garis pemisah
    if (/^\s*(---+|\*\*\*+|___+)\s*$/.test(line)) {
      tutupParagraf();
      tutupDaftar();
      blocks.push({ kind: 'rule' });
      continue;
    }

    // ── judul #, ##, ###
    const judul = /^(#{1,3})\s+(.*)$/.exec(line);
    if (judul !== null) {
      tutupParagraf();
      tutupDaftar();
      const level = (judul[1] ?? '#').length as 1 | 2 | 3;
      blocks.push({ kind: 'heading', level, spans: parseInline(judul[2] ?? '') });
      continue;
    }

    // ── kutipan >
    const kutip = /^\s*>\s?(.*)$/.exec(line);
    if (kutip !== null) {
      tutupParagraf();
      tutupDaftar();
      blocks.push({ kind: 'quote', spans: parseInline(kutip[1] ?? '') });
      continue;
    }

    // ── butir daftar: "- ", "* ", "• ", "1. "
    //    `-` tanpa spasi hanya diterima bila isi baris langsung dibuka penanda
    //    (** atau `), agar teks seperti "a-b" atau "--flag" tidak jadi daftar.
    let isiButir: string | null = null;
    let indentasi = 0;
    const berbutir = /^(\s*)(?:[-*•]\s+|\d+[.)]\s+)(\S.*)$/.exec(line);
    if (berbutir !== null) {
      indentasi = (berbutir[1] ?? '').length;
      isiButir = berbutir[2] ?? '';
    } else {
      const rapat = /^(\s*)[-*](\*\*|__|`)(.*)$/.exec(line);
      if (rapat !== null) {
        indentasi = (rapat[1] ?? '').length;
        isiButir = `${rapat[2] ?? ''}${rapat[3] ?? ''}`;
      }
    }
    if (isiButir !== null) {
      tutupParagraf();
      const ordered = /^\s*\d/.test(line);
      if (daftar !== null && daftar.ordered !== ordered) tutupDaftar();
      if (daftar === null) daftar = { ordered, items: [] };
      daftar.items.push({ text: isiButir, depth: kedalaman(indentasi) });
      continue;
    }

    /**
     * Butir TANPA penanda: model sering membalas sebagai baris
     * `**Nama**: penjelasan` dipisah newline tanpa `-`. Bila dibiarkan, semua
     * baris tergabung jadi satu paragraf dan hasilnya menempel tanpa spasi.
     * Baris berlabel seperti itu diperlakukan sebagai butir daftar.
     */
    const label = /^\s*(\*\*|__)[^*_\n]+?\1\s*:/.test(line) || /^\s*`[^`]+`\s*:/.test(line);
    if (label) {
      tutupParagraf();
      if (daftar !== null && daftar.ordered) tutupDaftar();
      if (daftar === null) daftar = { ordered: false, items: [] };
      daftar.items.push({ text: line.trim(), depth: 0 });
      continue;
    }

    // ── baris lanjutan: masih bagian daftar bila ada daftar aktif & menjorok
    if (daftar !== null && /^\s{2,}/.test(raw)) {
      const akhir = daftar.items[daftar.items.length - 1];
      if (akhir !== undefined) {
        akhir.text = `${akhir.text} ${line.trim()}`;
      }
      continue;
    }

    tutupDaftar();
    bufferParagraf.push(line);
  }

  tutupParagraf();
  tutupDaftar();
  return blocks;
}
