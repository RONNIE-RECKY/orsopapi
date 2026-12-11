import { api } from '@okoa/mobile';
import type {
  CatalogCategory,
  CatalogKind,
  CreateOrderInput,
  CreateRequestInput,
  EstimateRequestInput,
  LatLng,
  OrderDTO,
  PlaceDetailDTO,
  PlaceDTO,
  PriceGuide,
  ProviderType,
  ServiceRequestDTO,
  ShopItemDTO,
  UserDTO,
  VehicleDTO,
  VehicleInput,
} from '@okoa/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

export const keys = {
  activeRequest: ['requests', 'active'] as const,
  history: ['requests', 'history'] as const,
  request: (id: string) => ['requests', id] as const,
  places: (type: ProviderType, at: LatLng | null, q?: string) => ['places', type, roundLocation(at), q ?? ''] as const,
  place: (id: string) => ['place', id] as const,
  vehicles: ['vehicles'] as const,
  shop: (filters: ShopFilters, at: LatLng | null) => ['shop', filters, roundLocation(at)] as const,
  shopItem: (id: string) => ['shop', 'item', id] as const,
  orders: (scope: 'open' | 'history') => ['orders', scope] as const,
  order: (id: string) => ['order', id] as const,
};

function roundLocation(at: LatLng | null) {
  return at ? `${at.lat.toFixed(3)},${at.lng.toFixed(3)}` : null;
}

export function useActiveRequest() {
  return useQuery({
    queryKey: keys.activeRequest,
    queryFn: async () =>
      (await api.get<ServiceRequestDTO[]>('/v1/requests', { query: { scope: 'active' } }))[0] ?? null,
    refetchInterval: 30_000,
  });
}

export function useRequestHistory() {
  return useQuery({
    queryKey: keys.history,
    queryFn: () => api.get<ServiceRequestDTO[]>('/v1/requests', { query: { scope: 'history' } }),
  });
}

export function useServiceRequest(id: string, live: boolean) {
  return useQuery({
    queryKey: keys.request(id),
    queryFn: () => api.get<ServiceRequestDTO>(`/v1/requests/${id}`),
    // Sockets deliver updates; polling only covers a dropped connection.
    refetchInterval: live ? 15_000 : false,
  });
}

export function usePlaces(type: ProviderType, at: LatLng | null, q?: string) {
  return useQuery({
    queryKey: keys.places(type, at, q),
    enabled: !!at,
    placeholderData: keepPreviousData,
    queryFn: () => api.get<PlaceDTO[]>('/v1/places', { query: { type, lat: at!.lat, lng: at!.lng, radiusKm: 25, q } }),
  });
}

export function usePlace(id: string, at: LatLng | null) {
  return useQuery({
    queryKey: keys.place(id),
    queryFn: () => api.get<PlaceDetailDTO>(`/v1/places/${id}`, { query: { lat: at?.lat, lng: at?.lng } }),
  });
}

export function useVehicles() {
  return useQuery({ queryKey: keys.vehicles, queryFn: () => api.get<VehicleDTO[]>('/v1/me/vehicles') });
}

export function useAddVehicle() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: VehicleInput) => api.post<VehicleDTO>('/v1/me/vehicles', input),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.vehicles }),
  });
}

export function useRemoveVehicle() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/v1/me/vehicles/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.vehicles }),
  });
}

/** The price range nearby providers would charge, refreshed as the request changes. */
export function usePriceGuide(input: EstimateRequestInput | null) {
  return useQuery({
    queryKey: [
      'price-guide',
      input?.service,
      input?.job,
      input?.issue,
      roundLocation(input?.pickup ?? null),
      roundLocation(input?.dropoff ?? null),
      input?.fuel?.fuelType,
      input?.fuel?.litres,
    ],
    enabled: !!input,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    queryFn: () => api.post<PriceGuide>('/v1/requests/estimate', input!),
  });
}

export function useCreateRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateRequestInput) => api.post<ServiceRequestDTO>('/v1/requests', input),
    onSuccess: (request) => {
      qc.setQueryData(keys.request(request.id), request);
      qc.setQueryData(keys.activeRequest, request);
    },
  });
}

export function useCancelRequest(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (reason: string | null) => api.post<ServiceRequestDTO>(`/v1/requests/${id}/cancel`, { reason }),
    onSuccess: (request) => {
      qc.setQueryData(keys.request(id), request);
      qc.setQueryData(keys.activeRequest, null);
      void qc.invalidateQueries({ queryKey: keys.history });
    },
  });
}

export function useRateRequest(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { score: number; comment: string | null }) =>
      api.post<ServiceRequestDTO>(`/v1/requests/${id}/rate`, input),
    onSuccess: (request) => {
      qc.setQueryData(keys.request(id), request);
      void qc.invalidateQueries({ queryKey: keys.history });
    },
  });
}

export function updateProfile(input: { fullName?: string; email?: string | null }) {
  return api.patch<UserDTO>('/v1/me', input);
}

/* ---------- Shop ---------- */

export interface ShopFilters {
  kind?: CatalogKind;
  category?: CatalogCategory;
  q?: string;
  providerId?: string;
  sort?: 'distance' | 'price';
}

export function useShopItems(filters: ShopFilters, at: LatLng | null) {
  return useQuery({
    queryKey: keys.shop(filters, at),
    enabled: !!at,
    placeholderData: keepPreviousData,
    queryFn: () =>
      api.get<ShopItemDTO[]>('/v1/shop/items', {
        query: { ...filters, q: filters.q || undefined, lat: at!.lat, lng: at!.lng, radiusKm: 25 },
      }),
  });
}

export function useShopItem(id: string, at: LatLng | null) {
  return useQuery({
    // Keyed on the position too, so the distance fills in once the phone knows where it is.
    queryKey: [...keys.shopItem(id), roundLocation(at)],
    placeholderData: keepPreviousData,
    queryFn: () => api.get<ShopItemDTO>(`/v1/shop/items/${id}`, { query: { lat: at?.lat, lng: at?.lng } }),
  });
}

export function useOrders(scope: 'open' | 'history') {
  return useQuery({
    queryKey: keys.orders(scope),
    queryFn: () => api.get<OrderDTO[]>('/v1/orders', { query: { scope } }),
    refetchInterval: scope === 'open' ? 30_000 : false,
  });
}

export function useOrder(id: string) {
  return useQuery({
    queryKey: keys.order(id),
    queryFn: () => api.get<OrderDTO>(`/v1/orders/${id}`),
    refetchInterval: 30_000,
  });
}

export function usePlaceOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateOrderInput) => api.post<OrderDTO>('/v1/orders', input),
    onSuccess: (order) => {
      qc.setQueryData(keys.order(order.id), order);
      void qc.invalidateQueries({ queryKey: ['orders'] });
    },
  });
}

export function useCancelOrder(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (reason: string | null) => api.post<OrderDTO>(`/v1/orders/${id}/cancel`, { reason }),
    onSuccess: (order) => {
      qc.setQueryData(keys.order(id), order);
      void qc.invalidateQueries({ queryKey: ['orders'] });
    },
  });
}
