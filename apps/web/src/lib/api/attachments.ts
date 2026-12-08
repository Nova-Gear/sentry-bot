/**
 * Klien upload lampiran.
 *
 * Mengirim file ke `/api/upload?session=...` dan mengembalikan deskriptor
 * untuk disertakan pada pesan berikutnya.
 */
import type { ChatAttachment } from '@sentry-bot/shared-types';

import { apiPost } from './client.ts';

interface StoredAttachment {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly path: string;
}

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp']);

function kindOf(name: string): ChatAttachment['kind'] {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  return IMAGE_EXTENSIONS.has(ext) ? 'image' : 'text';
}

export async function uploadAttachment(sessionId: string, file: File): Promise<ChatAttachment> {
  const form = new FormData();
  form.append('file', file);

  const stored = await apiPost<FormData, StoredAttachment>(
    `/api/upload?session=${encodeURIComponent(sessionId)}`,
    form,
  );

  return { path: stored.path, name: stored.name, kind: kindOf(stored.name) };
}

/** Ambil semua gambar dari clipboard event. */
export function imagesFromClipboard(event: ClipboardEvent): File[] {
  const items = event.clipboardData?.items;
  if (items === undefined) {
    return [];
  }
  const files: File[] = [];
  for (const item of items) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file !== null) {
        files.push(file);
      }
    }
  }
  return files;
}
