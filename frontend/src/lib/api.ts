/**
 * api.ts - backend base URLs, CSRF handling and a fetch() interceptor.
 *
 * The legacy whiteboard/page modules call fetch('/api/...') with relative URLs.
 * The standalone SPA runs on a different origin (Vercel or localhost:5173), so
 * this interceptor rewrites backend paths to VITE_API_URL, sends credentials and
 * attaches the X-XSRF-TOKEN header on state-changing requests.
 */

export const API_BASE: string = ((import.meta as any).env?.VITE_API_URL || 'http://localhost:8080').replace(/\/+$/, '');
export const WS_URL: string =
  (import.meta as any).env?.VITE_WS_URL || API_BASE.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:') + '/ws';

let csrfToken: string | null = null;
let csrfHeader = 'X-XSRF-TOKEN';

export function setCsrfToken(token: string | null, header?: string | null) {
  if (token) csrfToken = token;
  if (header) csrfHeader = header;
}

export function getCsrfToken(): string | null {
  return csrfToken;
}

export function applyTheme(theme?: string | null) {
  if (!theme || theme === 'system') {
    document.documentElement.removeAttribute('data-theme');
  } else {
    document.documentElement.setAttribute('data-theme', theme);
  }
}

export function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return API_BASE + path;
}

const BACKEND_PREFIXES = ['/api/', '/boards/', '/settings/', '/templates/use/'];
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function shouldRewrite(path: string): boolean {
  if (path === '/login' || path === '/logout') return true;
  return BACKEND_PREFIXES.some((prefix) => path.startsWith(prefix));
}

const originalFetch = window.fetch.bind(window);

if (!(window as any).__cdFetchPatched) {
  (window as any).__cdFetchPatched = true;
  window.fetch = async function patchedFetch(input: any, init?: any): Promise<Response> {
    let rawUrl: string;
    let method: string;
    if (typeof input === 'string') {
      rawUrl = input;
    } else if (input instanceof URL) {
      rawUrl = input.toString();
    } else if (input && typeof input.url === 'string') {
      rawUrl = input.url;
    } else {
      rawUrl = String(input);
    }
    method = (init?.method || (input && input.method) || 'GET').toUpperCase();

    let path = rawUrl;
    if (/^https?:\/\//i.test(rawUrl)) {
      try {
        const u = new URL(rawUrl);
        if (u.origin === window.location.origin) {
          path = u.pathname + u.search;
        }
      } catch (_) {
        /* leave as-is */
      }
    }

    const rewrite = !/^https?:\/\//i.test(path) && shouldRewrite(path);
    const targetUrl = rewrite ? API_BASE + path : rawUrl;
    const isBackend = targetUrl.startsWith(API_BASE);

    const opts: any = init ? { ...init } : {};
    if (isBackend) {
      if (!opts.credentials) opts.credentials = 'include';
    }
    if (isBackend && MUTATING.has(method)) {
      const headers = new Headers(opts.headers || (input && input.headers) || {});
      if (!headers.has(csrfHeader) && !headers.has('X-XSRF-TOKEN') && csrfToken) {
        headers.set(csrfHeader, csrfToken);
      }
      opts.headers = headers;
    }

    // Request objects cannot be re-targeted in place; legacy code passes string URLs.
    const passInput = typeof input === 'string' || input instanceof URL ? targetUrl : input;
    let response: Response;
    try {
      response = await originalFetch(passInput, opts);
    } catch (err) {
      throw err;
    }

    if (isBackend) {
      if (path.startsWith('/api/auth/me') && response.ok) {
        try {
          const data = await response.clone().json();
          if (data && data.csrfToken) setCsrfToken(data.csrfToken, data.csrfHeader);
          if (data && data.theme) applyTheme(data.theme);
        } catch (_) {
          /* ignore */
        }
      }
      if (response.status === 401 && !path.startsWith('/api/auth/') && path !== '/login') {
        if (!['/auth', '/login', '/register'].includes(window.location.pathname)) {
          window.location.href = '/auth';
        }
      }
    }
    return response;
  };
}

export async function fetchAuthMe(): Promise<any> {
  const res = await originalFetch(API_BASE + '/api/auth/me', { credentials: 'include' });
  if (!res.ok) throw new Error('Failed to load auth config');
  const data = await res.json();
  if (data?.csrfToken) setCsrfToken(data.csrfToken, data.csrfHeader);
  applyTheme(data?.theme);
  return data;
}

export function readCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
  return match ? decodeURIComponent(match[1]) : null;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function initialsOf(name?: string | null): string {
  if (!name) return 'JD';
  return name.substring(0, 2).toUpperCase();
}
