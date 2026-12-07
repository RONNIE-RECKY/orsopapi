import type { ApiErrorBody, AuthTokens, StaffDTO, StaffSessionDTO } from '@okoa/shared';
import { useSyncExternalStore } from 'react';

const API_URL = (import.meta.env.VITE_API_URL ?? 'http://localhost:4000').replace(/\/$/, '');

/**
 * The refresh token lives in sessionStorage so a closed tab ends the session;
 * the access token is only ever held in memory.
 */
const REFRESH_KEY = 'okoa.console.refresh';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

type SessionState = { status: 'loading' } | { status: 'signedOut' } | { status: 'signedIn'; staff: StaffDTO };

let state: SessionState = { status: 'loading' };
let accessToken: string | null = null;
const listeners = new Set<() => void>();

function setState(next: SessionState) {
  state = next;
  listeners.forEach((l) => l());
}

export function useSession() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

let refreshing: Promise<boolean> | null = null;

async function refresh(): Promise<boolean> {
  const refreshToken = sessionStorage.getItem(REFRESH_KEY);
  if (!refreshToken) return false;
  refreshing ??= (async () => {
    try {
      const tokens = await raw<AuthTokens>('POST', '/v1/auth/refresh', { refreshToken });
      accessToken = tokens.accessToken;
      sessionStorage.setItem(REFRESH_KEY, tokens.refreshToken);
      return true;
    } catch {
      sessionStorage.removeItem(REFRESH_KEY);
      return false;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

async function raw<T>(method: string, path: string, body?: unknown, token?: string | null): Promise<T> {
  const res = await fetch(API_URL + path, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : undefined;
  if (!res.ok) {
    const err = (data as ApiErrorBody | undefined)?.error;
    throw new ApiError(
      res.status,
      err?.code ?? 'http_error',
      err?.message ?? `Request failed (${res.status})`,
      err?.details,
    );
  }
  return data as T;
}

async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  try {
    return await raw<T>(method, path, body, accessToken);
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 401) throw err;
    if (!(await refresh())) {
      accessToken = null;
      setState({ status: 'signedOut' });
      throw err;
    }
    return raw<T>(method, path, body, accessToken);
  }
}

function toQuery(params: Record<string, string | number | undefined | null>) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const api = {
  get: <T>(path: string, query: Record<string, string | number | undefined | null> = {}) =>
    send<T>('GET', path + toQuery(query)),
  post: <T>(path: string, body: unknown = {}) => send<T>('POST', path, body),
};

export async function restoreSession() {
  if (!(await refresh())) return setState({ status: 'signedOut' });
  try {
    setState({ status: 'signedIn', staff: await raw<StaffDTO>('GET', '/v1/admin/me', undefined, accessToken) });
  } catch {
    setState({ status: 'signedOut' });
  }
}

export async function signIn(email: string, password: string) {
  const session = await raw<StaffSessionDTO>('POST', '/v1/admin/auth/login', { email, password });
  accessToken = session.accessToken;
  sessionStorage.setItem(REFRESH_KEY, session.refreshToken);
  setState({ status: 'signedIn', staff: session.staff });
}

export async function signOut() {
  const refreshToken = sessionStorage.getItem(REFRESH_KEY);
  sessionStorage.removeItem(REFRESH_KEY);
  accessToken = null;
  setState({ status: 'signedOut' });
  if (refreshToken) await raw('POST', '/v1/auth/logout', { refreshToken }).catch(() => undefined);
}

export function errorMessage(err: unknown) {
  if (err instanceof Error) return err.message;
  return 'Something went wrong';
}
