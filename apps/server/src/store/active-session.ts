/**
 * Penunjuk sesi aktif.
 *
 * Sesi aktif disimpan di memori proses (bukan di disk). Saat app dibuka
 * kembali, UI memilih sesi sendiri — sama seperti perilaku aplikasi chat pada
 * umumnya: buka app = sesi kosong, riwayat tetap tersedia di sidebar.
 */
let activeSessionId: string | null = null;

export function getActiveSessionId(): string | null {
  return activeSessionId;
}

export function setActiveSessionId(id: string | null): void {
  activeSessionId = id;
}
