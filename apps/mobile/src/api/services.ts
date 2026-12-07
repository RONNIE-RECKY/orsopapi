import { useEffect, useMemo, useState } from "react";
import { useStore } from "../state/store";
import { ApiClient, ApiError, PriceStream, type Account, type SymbolRow } from "./client";

let current: { key: string; api: ApiClient; stream: PriceStream } | undefined;
const statusListeners = new Set<(c: boolean) => void>();
let connected = false;
const reconnectListeners = new Set<() => void>();

/** Run `fn` whenever the price stream reconnects after a drop. */
export function onStreamReconnect(fn: () => void): () => void {
  reconnectListeners.add(fn);
  return () => void reconnectListeners.delete(fn);
}

/** Shared API client and price stream, rebuilt when server settings change. */
export function services(serverUrl: string, token: string) {
  const key = `${serverUrl}|${token}`;
  if (!current || current.key !== key) {
    current?.stream.close();
    const api = new ApiClient({ serverUrl, token });
    const stream = new PriceStream(api.streamUrl());
    stream.onReconnect = () => {
      for (const l of reconnectListeners) l();
    };
    stream.onStatus = (c) => {
      connected = c;
      for (const l of statusListeners) l(c);
    };
    current = { key, api, stream };
  }
  return current;
}

export function useServices() {
  const serverUrl = useStore((s) => s.settings.serverUrl);
  const token = useStore((s) => s.settings.token);
  return useMemo(() => services(serverUrl, token), [serverUrl, token]);
}

export function useConnected(): boolean {
  const [c, setC] = useState(connected);
  useEffect(() => {
    statusListeners.add(setC);
    return () => void statusListeners.delete(setC);
  }, []);
  return c;
}

let symbolCache: { key: string; rows: SymbolRow[] } | undefined;

export function useSymbols(): { rows: SymbolRow[]; error?: string } {
  const { api, key } = useServices();
  const [state, setState] = useState<{ rows: SymbolRow[]; error?: string }>(() =>
    symbolCache?.key === key ? { rows: symbolCache.rows } : { rows: [] },
  );
  useEffect(() => {
    let alive = true;
    api
      .symbols()
      .then((r) => {
        symbolCache = { key, rows: r.symbols };
        if (alive) setState({ rows: r.symbols });
      })
      .catch((e: Error) => alive && setState((s) => ({ rows: s.rows, error: e.message })));
    return () => {
      alive = false;
    };
  }, [api, key]);
  return state;
}

export function useSymbolInfo(symbol: string): SymbolRow | undefined {
  const { rows } = useSymbols();
  return rows.find((r) => r.symbol === symbol);
}

// ---- account ----
let accountCache: { key: string; account: Account } | undefined;
const accountListeners = new Set<() => void>();

export function refreshAccount(): void {
  const { settings } = useStore.getState();
  if (!settings.token) return;
  const { api, key } = services(settings.serverUrl, settings.token);
  api
    .me()
    .then((account) => {
      accountCache = { key, account };
      for (const l of accountListeners) l();
    })
    .catch((e) => {
      // Expired or revoked session: sign out.
      if (e instanceof ApiError && e.status === 401) useStore.getState().updateSettings({ token: "" });
    });
}

/** The signed-in user, plan and today's usage. */
export function useAccount(): Account | undefined {
  const { key } = useServices();
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    accountListeners.add(l);
    if (accountCache?.key !== key) refreshAccount();
    return () => void accountListeners.delete(l);
  }, [key]);
  return accountCache?.key === key ? accountCache.account : undefined;
}
