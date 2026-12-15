import type { CatalogModel, MetricsSummary, Project, ProviderInfo, Selection, Strategy } from './types';

/** Backend base URL. Empty = same origin (the Vite dev server proxies /api, /ws and /preview). */
export const API_BASE: string = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';

const TOKEN_KEY = 'deepforge.accessToken';

export function getAccessToken(): string {
  return localStorage.getItem(TOKEN_KEY) ?? '';
}

export function setAccessToken(token: string): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const token = getAccessToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  } catch {
    throw new ApiError(0, 'Cannot reach the DeepForge backend. Is it running on port 8000?');
  }
  if (!res.ok) {
    let message = res.statusText;
    try {
      const body = (await res.json()) as { detail?: string };
      if (body.detail) message = body.detail;
    } catch {
      /* not JSON */
    }
    throw new ApiError(res.status, message);
  }
  return (await res.json()) as T;
}

export interface Health {
  status: string;
  version: string;
  node: boolean;
  toolchain: { status: string; message: string };
}

export interface ProviderKey {
  provider: string;
  label: string;
  source: 'ui' | 'env' | 'default' | 'none';
  masked: string;
}

export interface ProviderTest {
  provider: string;
  configured: boolean;
  reachable: boolean;
  error: string;
  model_count: number;
  masked?: string;
}

export const api = {
  health: () => request<Health>('/api/health'),
  providers: () => request<ProviderKey[]>('/api/providers'),
  saveKey: (provider: string, key: string) =>
    request<ProviderTest>(`/api/providers/${provider}`, { method: 'PUT', body: JSON.stringify({ key }) }),
  testProvider: (provider: string) => request<ProviderTest>(`/api/providers/${provider}/test`, { method: 'POST' }),
  models: (refresh = false) =>
    request<{ providers: ProviderInfo[]; models: CatalogModel[] }>(`/api/models${refresh ? '?refresh=true' : ''}`),
  scout: (prompt: string, strategy: Strategy) =>
    request<Selection>('/api/scout', { method: 'POST', body: JSON.stringify({ prompt, strategy }) }),
  projects: () => request<Project[]>('/api/projects'),
  project: (id: string) => request<Project>(`/api/projects/${id}`),
  deleteProject: (id: string) => request<{ deleted: string }>(`/api/projects/${id}`, { method: 'DELETE' }),
  metrics: () => request<MetricsSummary>('/api/metrics'),
};

export async function downloadProject(id: string, name: string): Promise<void> {
  const headers: HeadersInit = {};
  const token = getAccessToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API_BASE}/api/projects/${id}/download`, { headers });
  if (!res.ok) throw new ApiError(res.status, 'Download failed');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name || 'project'}.zip`;
  a.click();
  URL.revokeObjectURL(url);
}

export function previewUrl(path: string): string {
  return `${API_BASE}${path}`;
}

export function wsUrl(): string {
  const base = API_BASE || window.location.origin;
  const url = new URL('/ws', base);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  const token = getAccessToken();
  if (token) url.searchParams.set('token', token);
  return url.toString();
}
