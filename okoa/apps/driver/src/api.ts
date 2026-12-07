import { api } from '@okoa/mobile';
import type {
  CreateRequestInput,
  Estimate,
  EstimateRequestInput,
  LatLng,
  PlaceDetailDTO,
  PlaceDTO,
  ProviderType,
  ServiceRequestDTO,
  UserDTO,
  VehicleDTO,
  VehicleInput,
} from '@okoa/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

export const keys = {
  activeRequest: ['requests', 'active'] as const,
  history: ['requests', 'history'] as const,
  request: (id: string) => ['requests', id] as const,
  places: (type: ProviderType, at: LatLng | null, q?: string) =>
    ['places', type, at ? `${at.lat.toFixed(3)},${at.lng.toFixed(3)}` : null, q ?? ''] as const,
  place: (id: string) => ['place', id] as const,
  vehicles: ['vehicles'] as const,
};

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

export function estimate(input: EstimateRequestInput) {
  return api.post<Estimate>('/v1/requests/estimate', input);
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
