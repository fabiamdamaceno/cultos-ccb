const SERVER_URL_STORAGE_KEY = 'ccb_server_base_url';

// Default local ADB-reverse / Raspberry Pi URL (falha em <3ms quando offline, sem travar em IP morto de LAN)
const DEFAULT_NATIVE_SERVER_URL = 'http://127.0.0.1:3001';

function isEmbeddedNativeWebView(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean((window as unknown as { CCBAndroid?: unknown }).CCBAndroid);
}

export function getApiBaseUrls(): string[] {
  if (!isEmbeddedNativeWebView()) {
    return ['']; // relative /api on web / Vite proxy / Cloudflare Workers
  }
  try {
    const custom = localStorage.getItem(SERVER_URL_STORAGE_KEY)?.trim().replace(/\/+$/, '');
    if (custom) return [custom];
  } catch {
    // ignore
  }
  return [DEFAULT_NATIVE_SERVER_URL];
}

export function setCustomServerUrl(url: string): void {
  try {
    const clean = url.trim().replace(/\/+$/, '');
    if (clean) localStorage.setItem(SERVER_URL_STORAGE_KEY, clean);
    else localStorage.removeItem(SERVER_URL_STORAGE_KEY);
  } catch {
    // ignore
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit | undefined,
  timeoutMs: number
): Promise<Response> {
  if (typeof AbortController === 'undefined') {
    return fetch(url, init);
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchFromBackend(
  path: string,
  init?: RequestInit & { timeoutMs?: number }
): Promise<Response | null> {
  const bases = getApiBaseUrls();
  const timeoutMs = init?.timeoutMs ?? 1200;
  for (const base of bases) {
    try {
      const res = await fetchWithTimeout(`${base}${path}`, init, timeoutMs);
      if (res.ok || res.status === 404) return res;
    } catch {
      // try next server base URL
    }
  }
  return null;
}

export const mapsConfig = {
  googleMapsApiKey: (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || '',
  ccbReportApiUrl: (import.meta.env.VITE_CCB_REPORT_API_URL as string | undefined)?.trim() || '',
  get hasGoogleMapsKey(): boolean {
    return this.googleMapsApiKey.length > 0;
  },
};
