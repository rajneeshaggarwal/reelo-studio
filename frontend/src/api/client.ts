// Typed API client. Thin fetch wrapper over the backend contract.
// See API_CONTRACT.md at the repository root.

import type {
  Project,
  MediaAsset,
  ExportJob,
  CreateProjectInput,
  UpdateProjectInput,
  StartExportInput,
  AssistResponse,
  Timeline,
} from '../types';

const API_BASE_URL: string =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api';

const FILES_BASE_URL: string =
  (import.meta.env.VITE_FILES_BASE_URL as string | undefined) ?? '';

export class ApiError extends Error {
  status: number;
  body: unknown;
  constructor(status: number, message: string, body: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  /** When set, body is sent as-is (e.g. FormData) without JSON serialization. */
  rawBody?: BodyInit;
  signal?: AbortSignal;
}

async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, rawBody, signal } = opts;

  const headers: Record<string, string> = {};
  let payload: BodyInit | undefined;

  // Double-submit CSRF: echo the readable REELO_CSRF cookie issued by the backend
  // on every state-changing request. The session itself stays in an HttpOnly cookie.
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase())) {
    const csrf = readCookie('REELO_CSRF');
    if (csrf) headers['X-CSRF-Token'] = csrf;
  }

  if (rawBody !== undefined) {
    payload = rawBody;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers,
    body: payload,
    signal,
    credentials: 'include',
  });

  if (!res.ok) {
    let errBody: unknown = null;
    try {
      errBody = await res.json();
    } catch {
      // non-JSON error response
    }
    const message =
      (errBody && typeof errBody === 'object' && 'message' in errBody
        ? String((errBody as { message: unknown }).message)
        : undefined) ?? `Request failed: ${res.status} ${res.statusText}`;
    if (res.status === 401 && !path.startsWith('/auth/')) {
      window.dispatchEvent(new Event('reelo:unauthorized'));
    }
    throw new ApiError(res.status, message, errBody);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  return (await res.json()) as T;
}

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const prefix = `${name}=`;
  for (const part of document.cookie.split(';')) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      try {
        return decodeURIComponent(trimmed.slice(prefix.length));
      } catch {
        return trimmed.slice(prefix.length);
      }
    }
  }
  return null;
}

/**
 * Resolve a relative `/files/...` URL coming from the API into an absolute URL.
 * In dev the Vite proxy handles `/files`, so the relative path works directly.
 */
export function resolveFileUrl(url: string | null | undefined): string {
  if (!url) return '';
  if (/^https?:\/\//i.test(url)) return url;
  return `${FILES_BASE_URL}${url}`;
}

// ---- Authentication, users and audit ----

export type UserRole = 'ADMIN' | 'EDITOR' | 'VIEWER';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export interface AuthStatus {
  initialized: boolean;
  authenticated: boolean;
  user: AuthUser | null;
}

export interface AuthResponse {
  user: AuthUser;
  expiresAt: string;
}

export function getAuthStatus(signal?: AbortSignal): Promise<AuthStatus> {
  return request<AuthStatus>('/auth/status', { signal });
}

export function setupWorkspace(name: string, email: string, password: string): Promise<AuthResponse> {
  return request<AuthResponse>('/auth/setup', {
    method: 'POST',
    body: { name, email, password },
  });
}

export function login(email: string, password: string): Promise<AuthResponse> {
  return request<AuthResponse>('/auth/login', {
    method: 'POST',
    body: { email, password },
  });
}

export function logout(): Promise<void> {
  return request<void>('/auth/logout', { method: 'POST' });
}

export function changePassword(currentPassword: string, newPassword: string): Promise<AuthResponse> {
  return request<AuthResponse>('/auth/password', {
    method: 'PUT',
    body: { currentPassword, newPassword },
  });
}

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  active: boolean;
  locked: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  updatedAt: string;
}

export function listUsers(signal?: AbortSignal): Promise<AdminUser[]> {
  return request<AdminUser[]>('/admin/users', { signal });
}

export function createUser(input: {
  name: string;
  email: string;
  password: string;
  role: UserRole;
}): Promise<AdminUser> {
  return request<AdminUser>('/admin/users', { method: 'POST', body: input });
}

export function updateUser(
  id: string,
  input: { name?: string; role?: UserRole; active?: boolean },
): Promise<AdminUser> {
  return request<AdminUser>(`/admin/users/${id}`, { method: 'PATCH', body: input });
}

export function resetUserPassword(id: string, password: string): Promise<void> {
  return request<void>(`/admin/users/${id}/reset-password`, {
    method: 'POST',
    body: { password },
  });
}

export interface AuditEventItem {
  id: number;
  occurredAt: string;
  actorId: string | null;
  actorEmail: string | null;
  actorRole: string | null;
  action: string;
  resourceType: string | null;
  resourceId: string | null;
  outcome: 'SUCCESS' | 'FAILURE' | string;
  details: string | null;
  ipAddress: string | null;
  userAgent: string | null;
}

export function listAuditEvents(
  params: { limit?: number; action?: string; outcome?: string } = {},
  signal?: AbortSignal,
): Promise<AuditEventItem[]> {
  const query = new URLSearchParams();
  if (params.limit) query.set('limit', String(params.limit));
  if (params.action) query.set('action', params.action);
  if (params.outcome) query.set('outcome', params.outcome);
  const qs = query.toString();
  return request<AuditEventItem[]>(`/admin/audit${qs ? `?${qs}` : ''}`, { signal });
}

// ---- Projects ----

export function listProjects(signal?: AbortSignal): Promise<Project[]> {
  return request<Project[]>('/projects', { signal });
}

export function createProject(input: CreateProjectInput): Promise<Project> {
  return request<Project>('/projects', { method: 'POST', body: input });
}

export function getProject(id: string, signal?: AbortSignal): Promise<Project> {
  return request<Project>(`/projects/${id}`, { signal });
}

export function updateProject(
  id: string,
  input: UpdateProjectInput,
  signal?: AbortSignal,
): Promise<Project> {
  return request<Project>(`/projects/${id}`, {
    method: 'PUT',
    body: input,
    signal,
  });
}

export function deleteProject(id: string): Promise<void> {
  return request<void>(`/projects/${id}`, { method: 'DELETE' });
}

// ---- Media ----

export function uploadMedia(
  projectId: string,
  file: File,
  signal?: AbortSignal,
): Promise<MediaAsset> {
  const form = new FormData();
  form.append('file', file);
  return request<MediaAsset>(`/projects/${projectId}/media`, {
    method: 'POST',
    rawBody: form,
    signal,
  });
}

export function listMedia(
  projectId: string,
  signal?: AbortSignal,
): Promise<MediaAsset[]> {
  return request<MediaAsset[]>(`/projects/${projectId}/media`, { signal });
}

export function deleteMedia(mediaId: string): Promise<void> {
  return request<void>(`/media/${mediaId}`, { method: 'DELETE' });
}

// ---- Stock media (Content tab) ----

export interface StockItem {
  id: string;
  type: 'VIDEO' | 'IMAGE';
  thumbnailUrl: string;
  downloadUrl: string;
  width?: number;
  height?: number;
  durationSec?: number;
  author?: string;
  sourceUrl?: string;
}

export interface StockSearchResponse {
  available: boolean;
  provider: string;
  items: StockItem[];
  message?: string;
}

export function searchStock(
  query: string,
  type: 'video' | 'image' | 'audio',
  page = 1,
  signal?: AbortSignal,
): Promise<StockSearchResponse> {
  const qs = `q=${encodeURIComponent(query)}&type=${type}&page=${page}`;
  return request<StockSearchResponse>(`/stock/search?${qs}`, { signal });
}

export function importStock(
  projectId: string,
  item: { id: string; type: string; downloadUrl: string; originalName?: string },
): Promise<MediaAsset> {
  return request<MediaAsset>(`/projects/${projectId}/stock/import`, {
    method: 'POST',
    body: item,
  });
}

// ---- Waveforms ----

export function getWaveform(
  mediaId: string,
  buckets = 400,
  signal?: AbortSignal,
): Promise<{ peaks: number[] }> {
  return request<{ peaks: number[] }>(`/media/${mediaId}/waveform?buckets=${buckets}`, { signal });
}

// ---- Filmstrips (multi-frame thumbnails for video timeline clips) ----

export function getFilmstrip(
  mediaId: string,
  count = 10,
  signal?: AbortSignal,
): Promise<{ url: string | null; count: number }> {
  return request<{ url: string | null; count: number }>(
    `/media/${mediaId}/filmstrip?count=${count}`,
    { signal },
  );
}

// ---- AI content labels (scene name per video asset, drawn on timeline clips) ----

export function getAssetLabel(
  mediaId: string,
  signal?: AbortSignal,
): Promise<{ label: string | null }> {
  return request<{ label: string | null }>(`/media/${mediaId}/label`, { signal });
}

// ---- Auto-captions (speech-to-text) ----

export interface CaptionSegment {
  start: number;
  end: number;
  text: string;
}

export interface CaptionResponse {
  available: boolean;
  engine: string | null;
  segments: CaptionSegment[];
  message?: string;
}

export function captionStatus(
  signal?: AbortSignal,
): Promise<{ available: boolean; engine: string | null }> {
  return request<{ available: boolean; engine: string | null }>('/captions/status', { signal });
}

export function generateCaptions(projectId: string, assetId: string): Promise<CaptionResponse> {
  return request<CaptionResponse>(`/projects/${projectId}/captions`, {
    method: 'POST',
    body: { assetId },
  });
}

// ---- Export ----

export function startExport(
  projectId: string,
  input: StartExportInput,
): Promise<ExportJob> {
  return request<ExportJob>(`/projects/${projectId}/export`, {
    method: 'POST',
    body: input,
  });
}

export function getExport(
  jobId: string,
  signal?: AbortSignal,
): Promise<ExportJob> {
  return request<ExportJob>(`/exports/${jobId}`, { signal });
}

// ---- Settings / AI providers ----

export interface ProviderStatus {
  connected: boolean;
  method: 'account' | 'key' | null;
  oauthAvailable: boolean;
  /** Only present in the response to connect() — a live credential check. */
  verified?: boolean;
  verifyError?: string;
}

export function getProviders(
  signal?: AbortSignal,
): Promise<Record<string, ProviderStatus>> {
  return request<Record<string, ProviderStatus>>('/settings/providers', { signal });
}

export function connectProvider(
  id: string,
  method: 'account' | 'key',
  value: string,
): Promise<ProviderStatus> {
  return request<ProviderStatus>(`/settings/providers/${id}`, {
    method: 'PUT',
    body: { method, value },
  });
}

export function disconnectProvider(id: string): Promise<void> {
  return request<void>(`/settings/providers/${id}`, { method: 'DELETE' });
}

export interface OAuthStart {
  sessionId: string;
  authorizeUrl: string;
}

/** Throws ApiError(409) when no OAuth client is configured for the provider. */
export function startOAuth(provider: string): Promise<OAuthStart> {
  return request<OAuthStart>(`/oauth/${provider}/start`, { method: 'POST' });
}

export function getOAuthStatus(
  sessionId: string,
): Promise<{ status: string; error: string }> {
  return request<{ status: string; error: string }>(`/oauth/${sessionId}/status`);
}

// ---- Voiceover (text-to-speech) ----

export interface Voice {
  id: string;
  name: string;
  lang: string;
}

export function getVoices(
  signal?: AbortSignal,
): Promise<{ available: boolean; voices: Voice[] }> {
  return request<{ available: boolean; voices: Voice[] }>('/tts/voices', { signal });
}

export function generateVoiceover(
  projectId: string,
  text: string,
  voice?: string,
): Promise<MediaAsset> {
  return request<MediaAsset>(`/projects/${projectId}/voiceover`, {
    method: 'POST',
    body: { text, voice },
  });
}

// ---- AI assist ----

export function assist(
  projectId: string,
  command: string,
  time: number,
  timeline: Timeline,
  opts?: { selectedIds?: string[]; history?: { role: string; text: string }[] },
  signal?: AbortSignal,
): Promise<AssistResponse> {
  return request<AssistResponse>(`/projects/${projectId}/assist`, {
    method: 'POST',
    body: {
      command,
      time,
      timeline,
      selectedIds: opts?.selectedIds ?? [],
      history: opts?.history ?? [],
    },
    signal,
  });
}
