/**
 * Tipe izin agent.
 *
 * Dulu didefinisikan di `store/agent-store.ts`. Store itu dihapus karena
 * "agent kustom" adalah lapisan aplikasi, bukan konsep hermes. Yang masih
 * dipakai hanya tipe ini: pemetaan izin ke toolset hermes.
 */
export type PermissionEffect = 'allow' | 'ask' | 'deny';

export interface AgentPermission {
  readonly action: string;
  readonly resource: string;
  readonly effect: PermissionEffect;
}
