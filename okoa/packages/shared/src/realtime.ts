import type { OfferDTO, OrderDTO, ServiceRequestDTO } from './dto';
import type { ProviderStatus } from './providers';

export interface LocationPing {
  lat: number;
  lng: number;
  heading?: number | null;
  speed?: number | null;
}

export interface RequestLocationEvent extends LocationPing {
  requestId: string;
  role: 'provider' | 'customer';
  at: string;
}

export interface ServerToClientEvents {
  'offer:new': (offer: OfferDTO) => void;
  'offer:closed': (payload: { offerId: string; requestId: string; reason: 'taken' | 'cancelled' | 'expired' }) => void;
  'request:updated': (request: ServiceRequestDTO) => void;
  'request:location': (payload: RequestLocationEvent) => void;
  'provider:status': (payload: { status: ProviderStatus; reason: string | null }) => void;
  'order:updated': (order: OrderDTO) => void;
}

export interface ClientToServerEvents {
  'location:update': (ping: LocationPing) => void;
  'request:watch': (requestId: string, ack?: (ok: boolean) => void) => void;
}
