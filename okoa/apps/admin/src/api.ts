import type { ApiErrorBody, StaffDTO, StaffSessionDTO } from '@okoa/shared';
import { useSyncExternalStore } from 'react';

const API_URL = (import.meta.env.VITE_API_URL ?? 'http://localhost:4000').replace(/\/$/, '');

/**
 * The refresh token is an httpOnly cookie the API sets for its own sign-in
 * routes, so no script on the page can read it; the access token is only ever
 * held in memory. Nothing about the session is kept in browser storage.
 */
const AUTH_HEADERS = { 'x-okoa-console': '1' };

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

let refreshing: Promise<StaffDTO | null> | null = null;

async function refresh(): Promise<StaffDTO | null> {
  refreshing ??= (async () => {
    try {
      const session = await authCall<StaffSessionDTO>('/refresh');
      accessToken = session.accessToken;
      return session.staff;
    } catch {
      return null;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

/** Calls one of the console's sign-in routes, the only ones that carry the session cookie. */
function authCall<T>(path: string, body?: unknown) {
  return raw<T>('POST', `/v1/admin/auth${path}`, body, null, true);
}

async function raw<T>(
  method: string,
  path: string,
  body?: unknown,
  token?: string | null,
  withSession = false,
): Promise<T> {
  const res = await fetch(API_URL + path, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(withSession ? AUTH_HEADERS : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: withSession ? 'include' : 'omit',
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
  const staff = await refresh();
  setState(staff ? { status: 'signedIn', staff } : { status: 'signedOut' });
}

export async function signIn(email: string, password: string) {
  const session = await authCall<StaffSessionDTO>('/login', { email, password });
  accessToken = session.accessToken;
  setState({ status: 'signedIn', staff: session.staff });
}

export async function signOut() {
  accessToken = null;
  setState({ status: 'signedOut' });
  await authCall('/logout').catch(() => undefined);
}

export function errorMessage(err: unknown) {
  if (err instanceof Error) return err.message;
  return 'Something went wrong';
}
