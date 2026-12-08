/**
 * Menyiapkan lampiran untuk dikirim ke gateway hermes.
 *
 * Gateway memakai format OpenAI Chat Completions multimodal:
 *   content: [
 *     { type: 'text',      text: '...' },
 *     { type: 'image_url', image_url: { url: 'data:image/png;base64,...' } },
 *   ]
 *
 * Gambar dikirim sebagai data URI agar tidak butuh server file terpisah.
 * File teks disisipkan sebagai blok teks berlabel path, karena model perlu
 * tahu konteks nama file.
 */
import { readFileSync, statSync } from 'node:fs';

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_TEXT_BYTES = 200 * 1024;

const IMAGE_EXTENSIONS: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};

export interface ContentPart {
  readonly type: 'text' | 'image_url';
  readonly text?: string;
  readonly image_url?: { readonly url: string };
}

export interface PromptPartInput {
  readonly path: string;
  readonly name: string;
  readonly kind: 'image' | 'text';
}

function extensionOf(name: string): string {
  const index = name.lastIndexOf('.');
  return index === -1 ? '' : name.slice(index).toLowerCase();
}

/** Ubah satu lampiran menjadi part konten, atau null bila tidak bisa dipakai. */
export function attachmentToPart(input: PromptPartInput): ContentPart | null {
  try {
    const stats = statSync(input.path);

    if (input.kind === 'image') {
      const mime = IMAGE_EXTENSIONS[extensionOf(input.name)];
      if (mime === undefined || stats.size > MAX_IMAGE_BYTES) {
        return null;
      }
      const base64 = readFileSync(input.path).toString('base64');
      return { type: 'image_url', image_url: { url: `data:${mime};base64,${base64}` } };
    }

    if (stats.size > MAX_TEXT_BYTES) {
      return {
        type: 'text',
        text: `[lampiran ${input.name} terlalu besar (${Math.round(stats.size / 1024)} KB); minta user membuka bagian tertentu]`,
      };
    }

    const content = readFileSync(input.path, 'utf-8');
    return {
      type: 'text',
      text: `--- lampiran: ${input.name} ---\n${content}\n--- akhir ${input.name} ---`,
    };
  } catch {
    return null;
  }
}

/** Susun isi pesan: teks user dulu, lalu lampiran. */
export function buildPromptParts(
  text: string,
  attachments: readonly PromptPartInput[],
): readonly ContentPart[] {
  const parts: ContentPart[] = [{ type: 'text', text }];
  for (const attachment of attachments) {
    const part = attachmentToPart(attachment);
    if (part !== null) {
      parts.push(part);
    }
  }
  return parts;
}
