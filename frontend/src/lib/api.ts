export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, '') ?? 'http://127.0.0.1:4000';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly requestId?: string;
  public readonly fields?: Record<string, string>;

  constructor(
    status: number,
    code: string,
    message: string,
    requestId?: string,
    fields?: Record<string, string>
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.fields = fields;
  }
}

const TOKEN_STORAGE_KEY = 'smartenergy_tokens_v1';

export interface StoredTokens {
  accessToken: string;
  refreshToken: string;
}

export function getStoredTokens(): StoredTokens | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredTokens;
    return parsed.accessToken && parsed.refreshToken ? parsed : null;
  } catch {
    return null;
  }
}

export function setStoredTokens(tokens: StoredTokens | null): void {
  if (typeof window === 'undefined') return;
  if (!tokens) {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  } else {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(tokens));
  }
}

let refreshPromise: Promise<StoredTokens | null> | null = null;

async function refreshSessionOnce(): Promise<StoredTokens | null> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    const current = getStoredTokens();
    if (!current?.refreshToken) return null;
    try {
      const res = await fetch(`${API_BASE}/api/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: current.refreshToken }),
      });
      if (!res.ok) {
        setStoredTokens(null);
        return null;
      }
      const json = await res.json();
      const updated: StoredTokens = {
        accessToken: json.data.accessToken,
        refreshToken: json.data.refreshToken,
      };
      setStoredTokens(updated);
      return updated;
    } catch {
      return null;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { skipAuth?: boolean } = {}
): Promise<T> {
  const { skipAuth, headers: customHeaders, ...rest } = options;
  const tokens = skipAuth ? null : getStoredTokens();

  const headers = new Headers(customHeaders);
  if (!headers.has('Content-Type') && rest.body && !(rest.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (tokens?.accessToken) {
    headers.set('Authorization', `Bearer ${tokens.accessToken}`);
  }

  let res = await fetch(`${API_BASE}${path}`, { ...rest, headers });

  if (res.status === 401 && !skipAuth && tokens?.refreshToken) {
    const rotated = await refreshSessionOnce();
    if (rotated) {
      headers.set('Authorization', `Bearer ${rotated.accessToken}`);
      res = await fetch(`${API_BASE}${path}`, { ...rest, headers });
    } else if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
      window.location.href = '/login';
    }
  }

  const contentType = res.headers.get('content-type') ?? '';
  if (!res.ok) {
    if (contentType.includes('application/json')) {
      const errBody = await res.json();
      throw new ApiError(
        res.status,
        errBody?.error?.code ?? 'REQUEST_FAILED',
        errBody?.error?.message ?? `Request failed (${res.status})`,
        errBody?.meta?.requestId,
        errBody?.error?.fields
      );
    }
    throw new ApiError(res.status, 'REQUEST_FAILED', `Request failed (${res.status})`);
  }

  const json = await res.json();
  return json.data as T;
}

export async function apiDownload(path: string, filename: string): Promise<void> {
  const tokens = getStoredTokens();
  const headers = new Headers();
  if (tokens?.accessToken) {
    headers.set('Authorization', `Bearer ${tokens.accessToken}`);
  }
  let res = await fetch(`${API_BASE}${path}`, { headers });
  if (res.status === 401 && tokens?.refreshToken) {
    const rotated = await refreshSessionOnce();
    if (rotated) {
      headers.set('Authorization', `Bearer ${rotated.accessToken}`);
      res = await fetch(`${API_BASE}${path}`, { headers });
    }
  }
  if (!res.ok) {
    const errBody = await res.json().catch(() => null);
    throw new ApiError(
      res.status,
      errBody?.error?.code ?? 'DOWNLOAD_FAILED',
      errBody?.error?.message ?? `Download failed (${res.status})`,
      errBody?.meta?.requestId
    );
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

