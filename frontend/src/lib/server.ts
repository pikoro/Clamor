const SERVER_URL_KEY = 'clamor_server_url';
const RECENT_SERVERS_KEY = 'clamor_recent_servers';

export function isDesktopApp(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    '__TAURI_INTERNALS__' in window ||
    'Capacitor' in window ||
    window.location.protocol === 'tauri:' ||
    window.location.protocol === 'capacitor:' ||
    window.location.protocol === 'app:' ||
    window.location.protocol === 'file:' ||
    window.location.hostname === 'tauri.localhost' ||
    navigator.userAgent.includes('Electron')
  );
}

export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (!/^https?:\/\//i.test(trimmed)) {
    return `http://${trimmed}`;
  }
  return trimmed;
}

export function getServerUrl(): string {
  const stored = localStorage.getItem(SERVER_URL_KEY);
  if (stored !== null) return stored;
  return isDesktopApp() ? 'http://localhost:3000' : '';
}

export function setServerUrl(raw: string): string {
  const normalized = normalizeServerUrl(raw);
  localStorage.setItem(SERVER_URL_KEY, normalized);
  if (normalized) {
    const recents = getRecentServers().filter((u) => u !== normalized);
    localStorage.setItem(RECENT_SERVERS_KEY, JSON.stringify([normalized, ...recents].slice(0, 6)));
  }
  return normalized;
}

export function getRecentServers(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_SERVERS_KEY);
    if (!raw) return isDesktopApp() ? ['http://localhost:3000'] : [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function apiBaseUrl(): string {
  const base = getServerUrl();
  return base ? `${base}/api/v1` : '/api/v1';
}

export function wsGatewayUrl(): string {
  const base = getServerUrl();
  if (base) {
    const wsBase = base.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
    return `${wsBase}/ws`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export function resolveMediaUrl(url?: string): string {
  if (!url) return '';
  if (/^https?:\/\//i.test(url) || url.startsWith('data:')) return url;
  const base = getServerUrl();
  if (base && url.startsWith('/')) {
    return `${base}${url}`;
  }
  return url;
}

export async function testServerConnection(rawUrl: string): Promise<{ ok: boolean; error?: string }> {
  const base = normalizeServerUrl(rawUrl);
  const endpoint = base ? `${base}/health` : '/health';
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    const res = await fetch(endpoint, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const data = await res.json();
    if (data?.service === 'clamor' || data?.status === 'ok') {
      return { ok: true };
    }
    return { ok: false, error: 'Not a Clamor server' };
  } catch (err: any) {
    return { ok: false, error: err?.name === 'AbortError' ? 'Connection timed out' : 'Server unreachable' };
  }
}
