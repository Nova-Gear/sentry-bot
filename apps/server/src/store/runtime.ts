/**
 * Container runtime bersama.
 *
 * Satu tempat untuk menyimpan referensi gateway yang aktif, sehingga route
 * (mis. ganti model) bisa me-restart gateway tanpa import melingkar ke
 * `index.ts` maupun ke dispatcher chat.
 */
import type { GatewayProcess } from '../agent/gateway-process.ts';

let current: GatewayProcess | null = null;

export function setGateway(gateway: GatewayProcess): void {
  current = gateway;
}

export function getGateway(): GatewayProcess | null {
  return current;
}
