import type { ClientToServerEvents, ServerToClientEvents } from '@okoa/shared';
import type { Server } from 'socket.io';

export type ServerEvent = keyof ServerToClientEvents;
export type EventPayload<E extends ServerEvent> = Parameters<ServerToClientEvents[E]>[0];

export interface SocketData {
  userId: string;
  providerId: string | null;
  sid: string;
}

export type IoServer = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

export const rooms = {
  user: (id: string) => `user:${id}`,
  provider: (id: string) => `provider:${id}`,
  request: (id: string) => `request:${id}`,
  session: (sid: string) => `session:${sid}`,
};

/**
 * Thin wrapper over Socket.IO so services can publish without knowing whether a
 * socket server is attached (it isn't in tests or one-off scripts).
 */
export class RealtimeHub {
  private io: IoServer | null = null;
  readonly log: { room: string; event: ServerEvent; payload: unknown }[] | null;

  constructor(options: { record?: boolean } = {}) {
    this.log = options.record ? [] : null;
  }

  attach(io: IoServer) {
    this.io = io;
  }

  private emit<E extends ServerEvent>(room: string, event: E, payload: EventPayload<E>) {
    this.log?.push({ room, event, payload });
    // Socket.IO's typed emit cannot narrow a generic event name, so widen here.
    (this.io?.to(room).emit as ((event: string, payload: unknown) => boolean) | undefined)?.(event, payload);
  }

  toUser<E extends ServerEvent>(userId: string, event: E, payload: EventPayload<E>) {
    this.emit(rooms.user(userId), event, payload);
  }

  toProvider<E extends ServerEvent>(providerId: string, event: E, payload: EventPayload<E>) {
    this.emit(rooms.provider(providerId), event, payload);
  }

  toRequest<E extends ServerEvent>(requestId: string, event: E, payload: EventPayload<E>) {
    this.emit(rooms.request(requestId), event, payload);
  }

  /** Drops the live connections of a sign-in that was just ended. */
  endSession(sid: string) {
    this.io?.in(rooms.session(sid)).disconnectSockets(true);
  }

  eventsFor(room: string, event?: ServerEvent) {
    return (this.log ?? []).filter((e) => e.room === room && (!event || e.event === event));
  }
}
