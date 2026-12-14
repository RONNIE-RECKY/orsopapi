import type { ApiErrorBody, AuthTokens } from '@okoa/shared';
import { Platform } from 'react-native';
import { runtimeConfig } from '../config';

/**
 * What the account's device list calls this phone, e.g. "Tecno Spark 10" or
 * "iPhone". Only sent when signing in or refreshing.
 */
function deviceName(): string {
  if (Platform.OS === 'android') {
    const { Brand, Model } = Platform.constants as { Brand?: string; Model?: string };
    const brand = Brand ? Brand.charAt(0).toUpperCase() + Brand.slice(1) : '';
    return [brand, Model].filter(Boolean).join(' ') || 'Android phone';
  }
  if (Platform.OS === 'ios') return Platform.isPad ? 'iPad' : 'iPhone';
  return '';
}

function authHeaders(path: string): Record<string, string> {
  const device = path.startsWith('/v1/auth/') ? deviceName() : '';
  return device ? { 'X-Okoa-Device': device } : {};
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  static isCode(err: unknown, code: string) {
    return err instanceof ApiError && err.code === code;
  }
}

export interface TokenSource {
  accessToken(): string | null;
  refreshToken(): string | null;
  onRefreshed(tokens: AuthTokens): Promise<void> | void;
  onExpired(): void;
}

let tokens: TokenSource | null = null;
let refreshing: Promise<boolean> | null = null;

export function bindTokenSource(source: TokenSource) {
  tokens = source;
}

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

interface RequestOptions {
  body?: unknown;
  query?: Record<string, string | number | boolean | null | undefined>;
  auth?: boolean;
  signal?: AbortSignal;
}

function buildUrl(path: string, query?: RequestOptions['query']) {
  const url = `${runtimeConfig().apiUrl}${path}`;
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== '') params.set(k, String(v));
  }
  const qs = params.toString();
  return qs ? `${url}?${qs}` : url;
}

async function refreshTokens(): Promise<boolean> {
  const refreshToken = tokens?.refreshToken();
  if (!refreshToken) return false;
  try {
    const res = await fetch(buildUrl('/v1/auth/refresh'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders('/v1/auth/refresh') },
      body: JSON.stringify({ refreshToken }),
    });
    if (!res.ok) return false;
    await tokens?.onRefreshed((await res.json()) as AuthTokens);
    return true;
  } catch {
    return false;
  }
}

async function send<T>(method: Method, path: string, opts: RequestOptions = {}, retried = false): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json', ...authHeaders(path) };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const access = opts.auth === false ? null : tokens?.accessToken();
  if (access) headers.Authorization = `Bearer ${access}`;

  let res: Response;
  try {
    res = await fetch(buildUrl(path, opts.query), {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal,
    });
  } catch {
    throw new ApiError(0, 'network', 'You appear to be offline. Check your connection and try again.');
  }

  if (res.status === 401 && access && !retried) {
    refreshing ??= refreshTokens().finally(() => {
      refreshing = null;
    });
    if (await refreshing) return send<T>(method, path, opts, true);
    tokens?.onExpired();
  }

  if (res.status === 204) return undefined as T;

  const text = await res.text();
  const data = text ? JSON.parse(text) : undefined;
  if (!res.ok) {
    const err = (data as ApiErrorBody | undefined)?.error;
    throw new ApiError(res.status, err?.code ?? 'http_error', err?.message ?? 'Something went wrong', err?.details);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string, opts?: Omit<RequestOptions, 'body'>) => send<T>('GET', path, opts),
  post: <T>(path: string, body?: unknown, opts?: RequestOptions) =>
    send<T>('POST', path, { ...opts, body: body ?? {} }),
  patch: <T>(path: string, body: unknown) => send<T>('PATCH', path, { body }),
  put: <T>(path: string, body: unknown) => send<T>('PUT', path, { body }),
  delete: <T = void>(path: string) => send<T>('DELETE', path),
};

/** Uploads a local file (from the camera, gallery or document picker) to a presigned URL. */
export async function uploadToSignedUrl(
  fileUri: string,
  target: { uploadUrl: string; headers: Record<string, string> },
) {
  const blob = await (await fetch(fileUri)).blob();
  const res = await fetch(target.uploadUrl, { method: 'PUT', headers: target.headers, body: blob });
  if (!res.ok) throw new ApiError(res.status, 'upload_failed', 'The upload did not go through. Please try again.');
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Something went wrong';
}
