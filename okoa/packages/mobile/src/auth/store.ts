import type { AuthTokens, SessionDTO, UserDTO } from '@okoa/shared';
import { create } from 'zustand';
import { api, bindTokenSource } from '../api/client';
import { runtimeConfig } from '../config';
import { secureStorage } from './storage';

type Status = 'loading' | 'signedOut' | 'signedIn';

interface AuthState {
  status: Status;
  user: UserDTO | null;
  accessToken: string | null;
  refreshToken: string | null;
  hydrate(): Promise<void>;
  signIn(session: SessionDTO): Promise<void>;
  setUser(user: UserDTO): void;
  signOut(): Promise<void>;
}

const key = (name: string) => `okoa.${runtimeConfig().app}.${name}`;

async function persistTokens(t: AuthTokens) {
  await secureStorage.set(key('refreshToken'), t.refreshToken);
}

export const useAuth = create<AuthState>((set, get) => ({
  status: 'loading',
  user: null,
  accessToken: null,
  refreshToken: null,

  async hydrate() {
    const refreshToken = await secureStorage.get(key('refreshToken'));
    if (!refreshToken) return set({ status: 'signedOut' });

    set({ refreshToken });
    try {
      const fresh = await api.post<AuthTokens>('/v1/auth/refresh', { refreshToken }, { auth: false });
      await persistTokens(fresh);
      set({ accessToken: fresh.accessToken, refreshToken: fresh.refreshToken });
      const user = await api.get<UserDTO>('/v1/me');
      set({ user, status: 'signedIn' });
    } catch {
      await secureStorage.remove(key('refreshToken'));
      set({ status: 'signedOut', accessToken: null, refreshToken: null, user: null });
    }
  },

  async signIn(session) {
    await persistTokens(session);
    set({
      status: 'signedIn',
      user: session.user,
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
    });
  },

  setUser(user) {
    set({ user });
  },

  async signOut() {
    const { refreshToken } = get();
    set({ status: 'signedOut', user: null, accessToken: null, refreshToken: null });
    await secureStorage.remove(key('refreshToken'));
    if (refreshToken) api.post('/v1/auth/logout', { refreshToken }, { auth: false }).catch(() => undefined);
  },
}));

bindTokenSource({
  accessToken: () => useAuth.getState().accessToken,
  refreshToken: () => useAuth.getState().refreshToken,
  async onRefreshed(tokens) {
    await persistTokens(tokens);
    useAuth.setState({ accessToken: tokens.accessToken, refreshToken: tokens.refreshToken });
  },
  onExpired() {
    void useAuth.getState().signOut();
  },
});
