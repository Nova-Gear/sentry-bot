/**
 * Klien REST tunggal untuk backend lokal.
 * Semua pemanggilan HTTP lewat sini supaya bentuk respons selalu konsisten.
 *
 * Base URL default kosong = same-origin. Saat dev, Vite memproksikan /api ke
 * backend. Di Tauri, backend dilayani di origin yang sama.
 */
import type { ApiResult } from '@sentry-bot/shared-types';

let baseUrl = '';

export function setBaseUrl(url: string): void {
  baseUrl = url.replace(/\/$/, '');
}

export function getBaseUrl(): string {
  return baseUrl;
}

async function parse<T>(response: Response): Promise<T> {
  const body = (await response.json()) as ApiResult<T>;
  if (!body.ok) {
    throw new Error(`${body.code}: ${body.error}`);
  }
  return body.data;
}

export async function apiGet<T>(path: string): Promise<T> {
  const response = await fetch(`${baseUrl}${path}`, {
    headers: { Accept: 'application/json' },
  });
  return parse<T>(response);
}

export async function apiPost<B, T>(path: string, payload: B): Promise<T> {
  const isFormData = payload instanceof FormData;
  const response = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: isFormData
      ? { Accept: 'application/json' }
      : { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: isFormData ? payload : JSON.stringify(payload),
  });
  return parse<T>(response);
}

export async function apiDelete<T>(path: string): Promise<T> {
  const response = await fetch(`${baseUrl}${path}`, {
    method: 'DELETE',
    headers: { Accept: 'application/json' },
  });
  return parse<T>(response);
}
