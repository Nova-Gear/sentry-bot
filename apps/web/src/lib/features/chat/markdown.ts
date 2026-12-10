/**
 * Parse markdown jawaban model memakai `marked` versi yang sama dengan OpenCode
 * (`18.0.11`, lihat `catalog` di repo `sst/opencode`).
 *
 * Sebelumnya modul ini berisi parser regex buatan sendiri. Parser itu
 * menghasilkan bug berulang: `**` mentah saat streaming, butir daftar menempel,
 * `<ul>` ganda saat blok berubah, dan baris berlabel tidak dikenali sebagai
 * butir. Semua itu sudah ditangani lexer `marked`, jadi sekarang kita memakai
 * hasil lexer-nya langsung alih-alih mengurai ulang dengan regex.
 *
 * Berbeda dengan OpenCode yang merender HTML marked lewat `innerHTML` (aman bagi
 * mereka karena mempercayai model sepenuhnya), di sini token dipetakan menjadi
 * struktur data dan dirender Svelte. Isi jawaban model tidak pernah menjadi HTML,
 * sehingga HTML mentah dan tautan `javascript:` tidak bisa dieksekusi.
 */
import { Marked, type Token, type Tokens } from 'marked';

/** Satu potongan teks sebaris. */
export type InlineSpan =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'bold'; readonly text: string }
  | { readonly kind: 'italic'; readonly text: string }
  | { readonly kind: 'strike'; readonly text: string }
  | { readonly kind: 'code'; readonly text: string }
  | { readonly kind: 'link'; readonly text: string; readonly href: string };

/** Satu butir daftar; `depth` dari sarang daftar. */
export interface ListItem {
  readonly text: string;
  readonly depth: number;
}

/** Satu blok siap render. */
export type Block =
  | { readonly kind: 'paragraph'; readonly spans: readonly InlineSpan[] }
  | { readonly kind: 'heading'; readonly level: 1 | 2 | 3; readonly spans: readonly InlineSpan[] }
  | { readonly kind: 'list'; readonly ordered: boolean; readonly items: readonly ListItem[] }
  | { readonly kind: 'code'; readonly language: string; readonly text: string }
  | { readonly kind: 'quote'; readonly spans: readonly InlineSpan[] }
  | { readonly kind: 'table'; readonly head: readonly string[]; readonly rows: readonly (readonly string[])[] }
  | { readonly kind: 'rule' };

/** Satu instance; `marked` menyimpan state di instance. */
const parser = new Marked();

/** Hanya http/https yang dijadikan tautan; skema lain tetap teks. */
function amanHref(href: string): string | null {
  return /^https?:\/\//i.test(href) ? href : null;
}

/** Petakan token sebaris marked ke span. */
function spansDari(tokens: readonly Token[] | undefined): readonly InlineSpan[] {
  if (tokens === undefined) return [];
  const hasil: InlineSpan[] = [];
  for (const t of tokens) {
    switch (t.type) {
      case 'strong':
        hasil.push({ kind: 'bold', text: teksDatar(t.tokens) });
        break;
      case 'em':
        hasil.push({ kind: 'italic', text: teksDatar(t.tokens) });
        break;
      case 'del':
        hasil.push({ kind: 'strike', text: teksDatar(t.tokens) });
        break;
      case 'codespan':
        hasil.push({ kind: 'code', text: (t as Tokens.Codespan).text });
        break;
      case 'link': {
        const link = t as Tokens.Link;
        const href = amanHref(link.href);
        if (href === null) {
          // Skema berbahaya (mis. javascript:) dibiarkan sebagai teks biasa.
          hasil.push({ kind: 'text', text: teksDatar(link.tokens) });
        } else {
          hasil.push({ kind: 'link', text: teksDatar(link.tokens), href });
        }
        break;
      }
      case 'br':
        hasil.push({ kind: 'text', text: '\n' });
        break;
      case 'escape':
        hasil.push({ kind: 'text', text: (t as Tokens.Escape).text });
        break;
      case 'html':
        // HTML mentah TIDAK dijalankan; tampilkan sebagai teks apa adanya.
        hasil.push({ kind: 'text', text: (t as Tokens.HTML).text });
        break;
      case 'text':
      case 'paragraph': {
        const anak = (t as Tokens.Text).tokens;
        if (anak !== undefined && anak.length > 0) {
          hasil.push(...spansDari(anak));
        } else {
          hasil.push({ kind: 'text', text: (t as Tokens.Text).text });
        }
        break;
      }
      default:
        if ('text' in t && typeof t.text === 'string') {
          hasil.push({ kind: 'text', text: t.text });
        } else if ('tokens' in t && t.tokens !== undefined) {
          hasil.push(...spansDari(t.tokens));
        }
        break;
    }
  }
  return gabungTeks(hasil);
}

/** Gabungkan span teks yang berdampingan agar tidak membuat elemen berlebih. */
function gabungTeks(spans: readonly InlineSpan[]): readonly InlineSpan[] {
  const hasil: InlineSpan[] = [];
  for (const s of spans) {
    const akhir = hasil[hasil.length - 1];
    if (s.kind === 'text' && akhir?.kind === 'text') {
      hasil[hasil.length - 1] = { kind: 'text', text: akhir.text + s.text };
    } else if (s.kind !== 'text' || s.text.length > 0) {
      hasil.push(s);
    }
  }
  return hasil;
}

/** Teks polos dari token (untuk isi tautan/tebal). */
function teksDatar(tokens: readonly Token[] | undefined): string {
  return spansDari(tokens)
    .map((s) => (s.kind === 'link' ? s.text : s.text))
    .join('');
}

/**
 * Butir daftar dengan urutan asli dipertahankan.
 *
 * Dipisah dari `butirDari` karena kedalaman butir induk datang lebih dulu
 * daripada sub-daftar yang ikut setelahnya.
 */
function butirDariUrut(token: Tokens.List, depth = 0): ListItem[] {
  const hasil: ListItem[] = [];
  for (const item of token.items) {
    let teksButir = '';
    for (const t of item.tokens) {
      if (t.type === 'text' || t.type === 'paragraph') {
        const isi = (t as Tokens.Text).tokens;
        teksButir += isi !== undefined && isi.length > 0 ? teksDatar(isi) : t.text;
      }
    }
    hasil.push({ text: teksButir.trim() || item.text.trim(), depth });
    for (const t of item.tokens) {
      if (t.type === 'list') hasil.push(...butirDariUrut(t as Tokens.List, depth + 1));
    }
  }
  return hasil;
}

/** Parse satu baris teks (isi butir daftar) menjadi span sebaris. */
export function parseMarkdownInline(teks: string): readonly InlineSpan[] {
  const blok = parseMarkdown(teks);
  const paragraf = blok.find((b) => b.kind === 'paragraph');
  return paragraf !== undefined && 'spans' in paragraf ? paragraf.spans : [{ kind: 'text', text: teks }];
}

/**
 * Normalisasi baris berlabel menjadi butir daftar.
 *
 * `marked` hanya mengenali butir bila baris dibuka `-`, `*`, atau angka. Model
 * sering membalas `**Nama**: penjelasan` dipisah newline tanpa penanda apa pun,
 * sehingga semuanya menjadi satu paragraf dan terbaca menempel. Baris seperti
 * itu diberi awalan `- ` sebelum masuk lexer.
 *
 * Hanya berlaku untuk baris yang diawali penanda tebal/kode diikuti titik dua,
 * jadi prosa biasa tidak berubah menjadi daftar.
 */
function normalisasiLabel(source: string): string {
  // Lindungi isi blok kode agar tidak ikut diubah.
  const bagian = source.split(/(^```[\s\S]*?^```)/m);
  return bagian
    .map((potongan, i) => {
      if (i % 2 === 1) return potongan;
      return potongan
        .split('\n')
        .map((baris) =>
          /^\s*(\*\*|__)[^*_\n]+?\1\s*:/.test(baris) || /^\s*`[^`]+`\s*:/.test(baris)
            ? `- ${baris.trim()}`
            : baris,
        )
        .join('\n');
    })
    .join('');
}

/** Parse teks jawaban menjadi blok siap render. */
export function parseMarkdown(source: string): readonly Block[] {
  const tokens = parser.lexer(normalisasiLabel(source));
  const hasil: Block[] = [];

  const dorong = (tokens: readonly Token[], sarang = false): void => {
    for (const t of tokens) {
      switch (t.type) {
        case 'space':
          break;
        case 'paragraph':
          hasil.push({ kind: 'paragraph', spans: spansDari(t.tokens) });
          break;
        case 'heading': {
          const h = t as Tokens.Heading;
          const level = (Math.min(3, Math.max(1, h.depth)) as 1 | 2 | 3);
          hasil.push({ kind: 'heading', level, spans: spansDari(h.tokens) });
          break;
        }
        case 'list': {
          const l = t as Tokens.List;
          hasil.push({ kind: 'list', ordered: l.ordered === true, items: butirDariUrut(l) });
          break;
        }
        case 'code': {
          const c = t as Tokens.Code;
          hasil.push({ kind: 'code', language: c.lang ?? '', text: c.text });
          break;
        }
        case 'blockquote': {
          const b = t as Tokens.Blockquote;
          hasil.push({ kind: 'quote', spans: spansDari([...b.tokens].flatMap((x) => ('tokens' in x && x.tokens ? x.tokens : [x]))) });
          break;
        }
        case 'table': {
          const tb = t as Tokens.Table;
          hasil.push({
            kind: 'table',
            head: tb.header.map((c) => teksDatar(c.tokens)),
            rows: tb.rows.map((row) => row.map((c) => teksDatar(c.tokens))),
          });
          break;
        }
        case 'hr':
          hasil.push({ kind: 'rule' });
          break;
        case 'html':
          // HTML mentah ditampilkan sebagai teks, bukan dirender.
          hasil.push({ kind: 'paragraph', spans: [{ kind: 'text', text: (t as Tokens.HTML).text.trim() }] });
          break;
        default:
          if (!sarang && 'text' in t && typeof t.text === 'string' && t.text.trim().length > 0) {
            hasil.push({ kind: 'paragraph', spans: [{ kind: 'text', text: t.text }] });
          }
          break;
      }
    }
  };

  dorong(tokens);
  return hasil;
}

/**
 * Rapikan sintaks yang belum lengkap selama streaming.
 *
 * Lexer `marked` sudah menangani hampir semua kasus, tetapi saat teks tiba per
 * potongan token, penanda pembuka (`**`, `` ` ``) bisa datang tanpa penutup dan
 * tampil sebagai karakter mentah sesaat. Penanda yang jumlahnya ganjil dibuang
 * sampai pasangannya tiba. Pagar kode (```) tidak disentuh karena bisa
 * multi-baris.
 */
export function rapikanStreaming(text: string): string {
  let hasil = text;
  for (let putaran = 0; putaran < 3; putaran++) {
    const sebelum = hasil;
    hasil = potongMenggantung(hasil, '**');
    hasil = potongMenggantung(hasil, '__');
    hasil = potongMenggantung(hasil, '`');
    if (hasil === sebelum) break;
  }
  return hasil;
}

function potongMenggantung(text: string, penanda: string): string {
  const jumlah = text.split(penanda).length - 1;
  if (jumlah % 2 === 0) return text;
  const posisi = text.lastIndexOf(penanda);
  return posisi <= 0 ? text : text.slice(0, posisi);
}
