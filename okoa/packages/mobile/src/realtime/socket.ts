import type { ClientToServerEvents, LocationPing, ServerToClientEvents } from '@okoa/shared';
import { useEffect, useRef } from 'react';
import { io, type Socket } from 'socket.io-client';
import { create } from 'zustand';
import { useAuth } from '../auth/store';
import { runtimeConfig } from '../config';

export type OkoaSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/**
 * The socket lives in a store so screens that subscribe to events re-bind when
 * it is (re)created, regardless of whether they mounted before it existed.
 */
const useSocketStore = create<{ socket: OkoaSocket | null; token: string | null }>(() => ({
  socket: null,
  token: null,
}));

function connect(token: string) {
  const current = useSocketStore.getState();
  if (current.socket && current.token === token) return;
  current.socket?.disconnect();
  const { apiUrl, app } = runtimeConfig();
  const socket: OkoaSocket = io(apiUrl, {
    path: '/realtime',
    transports: ['websocket'],
    auth: { token, app },
    reconnectionDelayMax: 10_000,
  });
  useSocketStore.setState({ socket, token });
}

function disconnect() {
  useSocketStore.getState().socket?.disconnect();
  useSocketStore.setState({ socket: null, token: null });
}

/**
 * Opens a fresh connection with the same token. The server works out which
 * rooms to join during the handshake, so call this after something it relies on
 * changes, such as a business profile being created.
 */
export function reconnectRealtime() {
  const { token } = useSocketStore.getState();
  if (!token) return;
  disconnect();
  connect(token);
}

/** Keeps a single socket open while signed in, reconnecting when the access token rotates. */
export function useRealtimeConnection() {
  const token = useAuth((s) => s.accessToken);
  const status = useAuth((s) => s.status);

  useEffect(() => {
    if (status === 'signedIn' && token) connect(token);
    else disconnect();
  }, [status, token]);
}

type Listener = (...args: unknown[]) => void;

export function useSocketEvent<E extends keyof ServerToClientEvents>(event: E, handler: ServerToClientEvents[E]) {
  const ref = useRef(handler);
  ref.current = handler;
  const socket = useSocketStore((s) => s.socket);

  useEffect(() => {
    if (!socket) return;
    const listener: Listener = (...args) => (ref.current as Listener)(...args);
    // Socket.IO's typings cannot relate a generic event name to its listener.
    (socket.on as (e: string, l: Listener) => void)(event, listener);
    return () => {
      (socket.off as (e: string, l: Listener) => void)(event, listener);
    };
  }, [event, socket]);
}

/** Joins the live-location room for a request while the screen is open. */
export function useWatchRequest(requestId: string | null | undefined) {
  const socket = useSocketStore((s) => s.socket);
  useEffect(() => {
    if (!socket || !requestId) return;
    const join = () => socket.emit('request:watch', requestId);
    if (socket.connected) join();
    socket.on('connect', join);
    return () => {
      socket.off('connect', join);
    };
  }, [requestId, socket]);
}

export function useSocketConnected() {
  return useSocketStore((s) => Boolean(s.socket));
}

/** Returns false when the socket is down so callers can fall back to HTTP. */
export function sendLocation(ping: LocationPing) {
  const socket = useSocketStore.getState().socket;
  if (!socket?.connected) return false;
  socket.emit('location:update', ping);
  return true;
}
